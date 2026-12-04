from __future__ import annotations

import logging
import os
from datetime import datetime, timezone
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction


ALLOWED_DATABASE = "erp_003"

# Deletion order: strictly child-before-parent to satisfy all PostgreSQL FK constraints
# without triggering unrestricted CASCADE deletes.
CLEANUP_TABLES = [
    # 1. Comments, notifications, attachments
    ("erp_app_commentattachment", "Comment attachments"),
    ("erp_app_commentnotificationread", "Comment notification reads"),
    ("erp_app_comment", "Comments"),
    # 2. Tasks & timesheets
    ("erp_app_tasknotificationread", "Task notification reads"),
    ("erp_app_timesheet", "Timesheets"),
    ("erp_app_task", "Tasks"),
    ("erp_app_task_bak_20260425", "Tasks legacy backup table (2026-04-25)"),
    ("erp_app_timesheet_bak_20260425", "Timesheets legacy backup table (2026-04-25)"),
    # 3. Cut optimiser
    ("erp_app_cutsize", "Cut optimiser sizes"),
    ("erp_app_cutoptimiserrecord", "Cut optimiser records"),
    # 4. Stock retrieval / allocation / purchase / POs
    ("erp_app_projectcostingitemallocation", "Project costing item allocations (retrieval/return)"),
    ("erp_app_stockpurchaseitem", "Stock purchase items (GRN)"),
    ("erp_app_stockpurchasevendordetail", "Stock purchase vendor details"),
    ("erp_app_placestockorderitem", "Place stock order items"),
    ("erp_app_placestockorderinfo", "Place stock orders (PO)"),
    ("erp_app_stockmaintenance", "Stock maintenance records"),
    ("erp_app_stockmanufactureitem", "Stock manufacture items"),
    # 5. Project costing & quotations & templates & drawings
    ("erp_app_projectcostingiteminfo", "Project costing items"),
    ("erp_app_projectcostingtemplate", "Project costing templates"),
    ("erp_app_projectcostingsummaryinfo", "Project costing summaries"),
    ("erp_app_projectquotationiteminfo", "Project quotation items"),
    ("erp_app_projectquotationtemplate", "Project quotation templates"),
    ("erp_app_projectquotationsummaryinfo", "Project quotation summaries"),
    ("erp_app_projecttemplateitem", "Project template items"),
    ("erp_app_projecttemplate", "Project templates"),
    ("erp_app_projectlayoutdrawing", "Project layout drawings"),
    ("erp_app_itemcostinginfo", "Item costing info"),
    # 6. LCE & LCA
    ("erp_app_lca_balance_settlement", "LCA balance settlements"),
    ("erp_app_lca", "Landing Cost Actuals (LCA)"),
    ("erp_app_lcebalancesettlement", "LCE balance settlements"),
    ("erp_app_lceestimateitem", "LCE estimate items"),
    ("erp_app_lceestimate", "LCE estimates"),
    ("erp_app_lcecostdetail", "LCE cost details"),
    # 7. CDC Expenses
    ("erp_app_cdcteamexpense", "CDC team expenses"),
    # 8. Item Master & Item Code
    ("erp_app_labfurnitureitem", "Item Master (LabFurnitureItem)"),
    ("erp_app_itemcodename", "Item Code & Name Master"),
    # 9. Vendors, Projects, Customers
    ("erp_app_vendor", "Vendors / Suppliers"),
    ("erp_app_project", "Projects"),
    ("erp_app_customer", "Customers"),
    # 10. Django admin log
    ("django_admin_log", "Django admin log"),
]

# Retained tables: users, profiles, auth, permissions, content types, migrations, and system lookup configs.
RETAINED_TABLES = [
    ("auth_user", "User accounts & password hashes"),
    ("erp_app_userprofile", "User profiles & employee details"),
    ("auth_group", "User roles / groups"),
    ("auth_user_groups", "User-to-group assignments"),
    ("auth_permission", "Permissions"),
    ("auth_group_permissions", "Group permissions"),
    ("auth_user_user_permissions", "Direct user permissions"),
    ("django_content_type", "Django content types"),
    ("django_migrations", "Django migration history"),
    ("django_session", "Active user sessions"),
    ("erp_app_team", "System config: Teams"),
    ("erp_app_userstatusoption", "System config: User status options"),
    ("erp_app_activity", "System config: Task activities"),
    ("erp_app_approvalstatus_info", "System config: Approval statuses"),
    ("erp_app_costtypeinfo", "System config: Cost types"),
    ("erp_app_countrycurrency", "System config: Country currencies"),
    ("erp_app_expenseitem", "System config: Expense items"),
    ("erp_app_expensesession", "System config: Expense sessions"),
    ("erp_app_expensestatusoption", "System config: Expense status options"),
    ("erp_app_itemcategory", "System config: Item categories"),
    ("erp_app_itemtype_info", "System config: Item types"),
    ("erp_app_lca_charge_type_option", "System config: LCA charge types"),
    ("erp_app_lcechargetypeoption", "System config: LCE charge types"),
    ("erp_app_nonmoeproductseries_info", "System config: Non-MOE product series"),
    ("erp_app_nonstandardlab_info", "System config: Non-standard labs"),
    ("erp_app_projectcategory_info", "System config: Project categories"),
    ("erp_app_projectlifecyclestatusoption", "System config: Project lifecycle statuses"),
    ("erp_app_projectstatusoption", "System config: Project status options"),
    ("erp_app_projectsubcategory_info", "System config: Project subcategories"),
    ("erp_app_quotationstatusinfo", "System config: Quotation statuses"),
    ("erp_app_retrievalstatusinfo", "System config: Retrieval statuses"),
    ("erp_app_roomdatainfo", "System config: Room data options"),
    ("erp_app_standardlab_info", "System config: Standard labs"),
    ("erp_app_stockmaintenancetypeoption", "System config: Stock maintenance types"),
    ("erp_app_stockpurchasestatusoption", "System config: Stock purchase statuses"),
    ("erp_app_stockstatusinfo", "System config: Stock statuses"),
    ("erp_app_taskstatusoption", "System config: Task statuses"),
    ("erp_app_uom", "System config: Units of measurement"),
    ("erp_app_vendorcategory", "System config: Vendor categories"),
    ("erp_app_yesno_info", "System config: Yes/No options"),
]


class Command(BaseCommand):
    help = (
        "Safely clean all business, master, and transactional data in erp_003 "
        "while preserving users, profiles, roles, permissions, migrations, and system configs."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Preview affected tables, dependencies, and record counts without deleting data.",
        )
        parser.add_argument(
            "--confirm",
            action="store_true",
            help="Required flag to execute permanent deletion (ignored in --dry-run mode).",
        )
        parser.add_argument(
            "--yes",
            action="store_true",
            help="Skip interactive confirmation prompt (use only with --confirm).",
        )

    def _setup_logger(self, dry_run: bool) -> tuple[logging.Logger, Path]:
        log_dir = Path(settings.BASE_DIR) / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        mode = "dry_run" if dry_run else "execute"
        log_path = log_dir / f"cleanup_erp_data_{mode}_{ts}.log"

        logger = logging.getLogger(f"cleanup_erp_data_{ts}")
        logger.setLevel(logging.INFO)
        logger.handlers.clear()
        fh = logging.FileHandler(log_path, encoding="utf-8")
        fh.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s"))
        logger.addHandler(fh)
        return logger, log_path

    def _validate_database(self) -> str:
        engine = connection.settings_dict.get("ENGINE", "")
        if "postgresql" not in engine:
            raise CommandError(f"Unsupported database engine: {engine}. PostgreSQL required.")

        configured_name = connection.settings_dict.get("NAME")
        if configured_name != ALLOWED_DATABASE:
            raise CommandError(
                f"Database validation failed: Django is configured for '{configured_name}', "
                f"but cleanup is restricted exclusively to '{ALLOWED_DATABASE}'."
            )

        with connection.cursor() as cursor:
            cursor.execute("SELECT current_database()")
            actual_name = cursor.fetchone()[0]

        if actual_name != ALLOWED_DATABASE:
            raise CommandError(
                f"Database validation failed: connected to '{actual_name}', "
                f"expected '{ALLOWED_DATABASE}'."
            )
        return actual_name

    def _get_existing_tables(self) -> set[str]:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
            )
            return {row[0] for row in cursor.fetchall()}

    def _get_table_counts(self, tables: list[tuple[str, str]], existing: set[str]) -> dict[str, int]:
        counts = {}
        with connection.cursor() as cursor:
            for table_name, _ in tables:
                if table_name not in existing:
                    counts[table_name] = -1
                else:
                    cursor.execute(f'SELECT COUNT(*) FROM "{table_name}"')
                    counts[table_name] = cursor.fetchone()[0]
        return counts

    def _get_table_sequence(self, cursor, table_name: str) -> str | None:
        cursor.execute("SELECT pg_get_serial_sequence(%s, 'id')", [f'"{table_name}"'])
        row = cursor.fetchone()
        return row[0] if row and row[0] else None

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        confirm = options["confirm"]
        skip_prompt = options["yes"]

        if not dry_run and not confirm:
            raise CommandError(
                "Permanent deletion requires --confirm. Run with --dry-run first to preview."
            )

        logger, log_path = self._setup_logger(dry_run)
        db_name = self._validate_database()

        self.stdout.write(self.style.SUCCESS(f"Database verified: {db_name}"))
        logger.info("Database verified: %s", db_name)

        existing_tables = self._get_existing_tables()

        # Check for any unclassified tables in public schema
        classified = {t for t, _ in CLEANUP_TABLES} | {t for t, _ in RETAINED_TABLES}
        unclassified = sorted(existing_tables - classified)
        if unclassified:
            raise CommandError(
                f"Unclassified tables found in {db_name}: {unclassified}. "
                "Update CLEANUP_TABLES or RETAINED_TABLES before proceeding."
            )

        cleanup_before = self._get_table_counts(CLEANUP_TABLES, existing_tables)
        retained_before = self._get_table_counts(RETAINED_TABLES, existing_tables)

        total_to_delete = sum(c for c in cleanup_before.values() if c > 0)
        total_retained = sum(c for c in retained_before.values() if c > 0)

        self.stdout.write("\n=== TABLES TO BE CLEANED (in dependency order) ===")
        for idx, (table_name, desc) in enumerate(CLEANUP_TABLES, 1):
            cnt = cleanup_before[table_name]
            status_str = "MISSING" if cnt < 0 else str(cnt)
            line = f"  {idx:2d}. {table_name:42s} | rows: {status_str:>6s} | {desc}"
            self.stdout.write(line)
            logger.info("CLEANUP PLAN: %s", line)

        self.stdout.write(f"\nTotal records scheduled for deletion: {total_to_delete}")
        logger.info("Total records scheduled for deletion: %d", total_to_delete)

        self.stdout.write("\n=== TABLES TO BE RETAINED (untouched) ===")
        for table_name, desc in RETAINED_TABLES:
            cnt = retained_before[table_name]
            line = f"      {table_name:42s} | rows: {cnt:>6d} | {desc}"
            self.stdout.write(line)
            logger.info("RETAIN PLAN: %s", line)

        self.stdout.write(f"\nTotal retained records: {total_retained}")
        self.stdout.write(f"Log file: {log_path}")

        if dry_run:
            self.stdout.write(
                self.style.WARNING("\n[DRY-RUN COMPLETE] No records were deleted or modified.")
            )
            logger.info("Dry-run completed without modifications.")
            return

        if not skip_prompt:
            self.stdout.write(
                self.style.WARNING(
                    f"\nWARNING: You are about to permanently delete {total_to_delete} records "
                    f"from database '{db_name}'."
                )
            )
            typed = input(f"Type '{ALLOWED_DATABASE}' to confirm permanent deletion: ").strip()
            if typed != ALLOWED_DATABASE:
                logger.warning("Deletion aborted by user (confirmation input: %r).", typed)
                raise CommandError("Aborted: confirmation did not match 'erp_003'.")

        deleted_counts = {}
        reset_sequences = []

        try:
            with transaction.atomic():
                with connection.cursor() as cursor:
                    # Break nullable self-FKs and circular FKs before ordered deletion
                    if "erp_app_projectcostingiteminfo" in existing_tables:
                        cursor.execute(
                            'UPDATE "erp_app_projectcostingiteminfo" '
                            'SET "purchase_item_id" = NULL, "split_from_id" = NULL'
                        )
                    if "erp_app_stockpurchaseitem" in existing_tables:
                        cursor.execute(
                            'UPDATE "erp_app_stockpurchaseitem" SET "po_item_id" = NULL'
                        )

                    for table_name, _ in CLEANUP_TABLES:
                        if table_name not in existing_tables:
                            deleted_counts[table_name] = 0
                            continue
                        cursor.execute(f'DELETE FROM "{table_name}"')
                        deleted = cursor.rowcount
                        deleted_counts[table_name] = deleted
                        logger.info("DELETED %d rows from %s", deleted, table_name)

                        seq_name = self._get_table_sequence(cursor, table_name)
                        if seq_name:
                            cursor.execute("SELECT setval(%s, 1, false)", [seq_name])
                            reset_sequences.append(seq_name)
                            logger.info("RESET sequence %s -> 1 (is_called=false)", seq_name)

                # Post-delete verification inside transaction
                cleanup_after = self._get_table_counts(CLEANUP_TABLES, existing_tables)
                retained_after = self._get_table_counts(RETAINED_TABLES, existing_tables)

                non_empty = {t: c for t, c in cleanup_after.items() if c > 0}
                if non_empty:
                    raise RuntimeError(f"Cleanup verification failed; non-empty tables: {non_empty}")

                changed_retained = {
                    t: (retained_before[t], retained_after[t])
                    for t in retained_before
                    if retained_before[t] != retained_after[t]
                }
                if changed_retained:
                    raise RuntimeError(
                        f"Retained table counts changed unexpectedly: {changed_retained}"
                    )

        except Exception as exc:
            logger.exception("Cleanup failed and transaction was rolled back: %s", exc)
            raise CommandError(f"Cleanup failed and was rolled back: {exc}") from exc

        total_deleted = sum(deleted_counts.values())
        self.stdout.write(
            self.style.SUCCESS(
                f"\n[CLEANUP COMPLETE] Deleted {total_deleted} records across "
                f"{len(CLEANUP_TABLES)} tables and reset {len(reset_sequences)} sequences."
            )
        )
        self.stdout.write(f"Detailed log saved to: {log_path}")
