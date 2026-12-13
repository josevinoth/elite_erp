from .auth_api import (
    csrf_token_view,
    forgot_password_api_view,
    login_api_view,
    logout_api_view,
    register_api_view,
    register_meta_api_view,
    reset_password_api_view,
)
from .base_auth_form_view import BaseAuthFormView
from .cdc_team_expense_api import (
    cdc_team_expense_detail_api_view,
    cdc_team_expense_bulk_update_api_view,
    create_cdc_team_expense_api_view,
    create_expense_item_option_api_view,
    create_expense_session_option_api_view,
    create_expense_status_option_api_view,
    download_cdc_team_expense_template_api_view,
    import_cdc_team_expenses_excel_api_view,
    list_cdc_team_expense_meta_api_view,
    list_cdc_team_expenses_api_view,
)
from .comments_api import (
    list_comments_api_view,
    create_comment_api_view,
    comment_detail_api_view,
    download_comment_attachment_api_view,
    view_comment_attachment_api_view,
    delete_comment_attachment_api_view,
)
from .notifications_api import (
    list_header_notifications_api_view,
    list_unread_task_notifications_api_view,
    list_unread_message_notifications_api_view,
    mark_task_notifications_read_api_view,
    mark_message_notifications_read_api_view,
)
from .login_page_view import LoginPageView
from .lce_costing_api import (
    calculate_lce_cost_index_api_view,
    create_lce_cost_detail_api_view,
    download_lce_costing_template_api_view,
    export_lce_costing_excel_api_view,
    import_lce_costing_excel_api_view,
    lce_cost_detail_api_view,
    list_lce_cost_details_api_view,
    list_lce_costing_meta_api_view,
    list_lce_cost_details_by_project_api_view,
    bulk_save_lce_cost_details_api_view,
)
from .lce_estimate_api import (
    create_lce_charge_type_option_api_view,
    create_lce_estimate_api_view,
    check_lce_downstream_api_view,
    lce_estimate_meta_api_view,
    lce_estimate_record_api_view,
    lce_items_api_view,
    lce_purchase_history_api_view,
    lce_purchase_items_api_view,
    list_lce_estimates_api_view,
)
from .lca_api import (
    LCAAddSerializer,
    create_lca_actuals_api_view,
    create_lca_charge_type_option_api_view,
    check_lca_delete_api_view,
    check_lca_downstream_api_view,
    lca_actuals_meta_api_view,
    lca_actuals_record_api_view,
    lca_purchase_items_api_view,
    list_lca_actuals_api_view,
)
from .lab_furniture_item_api import (
    create_lab_furniture_item_category_api_view,
    create_lab_furniture_item_api_view,
    check_lab_furniture_item_downstream_api_view,
    list_lab_furniture_item_categories_api_view,
    lab_furniture_item_detail_api_view,
    list_lab_furniture_items_api_view,
    item_costing_cost_preview_api_view,
)
from .projects_api import (
    create_project_api_view,
    create_project_lifecycle_status_option_api_view,
    list_layout_drawing_approvals_api_view,
    list_projects_api_view,
    list_project_layout_drawings_api_view,
    list_project_lifecycle_meta_api_view,
    project_edit_api_view,
    project_detail_api_view,
    project_downstream_check_api_view,
    save_project_layout_drawings_api_view,
)
from .project_quotation_api import (
    create_project_quotation_item_api_view,
    bulk_update_quotation_items_api_view,
    initiate_quotation_item_retrieval_api_view,
    list_project_quotations_api_view,
    quotation_detail_api_view,
    quotation_item_detail_api_view,
    quotation_items_api_view,
    quotations_api_view,
    project_quotation_item_detail_api_view,
)
from .project_quotation_view import (
    ProjectQuotationItemView,
    ProjectQuotationSummaryView,
    ProjectQuotationView,
    ProjectQuotationListView,
)
from .project_costing_view import ProjectCostingItemView, ProjectCostingSummaryView
from .project_costing_api import (
    project_costing_api_view,
    project_costing_detail_api_view,
    project_costing_downstream_check_api_view,
    project_costing_edit_api_view,
    generate_project_costing_api_view,
    download_costing_items_import_template_api_view,
    import_costing_items_excel_api_view,
    project_costing_items_api_view,
    project_costing_item_detail_api_view,
    stock_retrieval_api_view,
    stock_retrieval_item_detail_api_view,
    stock_return_api_view,
    stock_return_item_detail_api_view,
)
from .items_to_order_api import items_to_order_api_view
from .place_stock_order_api import (
    place_stock_order_api_view,
    place_stock_order_meta_api_view,
    list_placed_stock_orders_api_view,
    placed_stock_order_detail_api_view,
    place_stock_order_vendors_api_view,
    create_place_stock_order_api_view,
    cancel_placed_stock_order_api_view,
)
from .register_view import RegisterView
from .stock_maintenance_api import (
    create_stock_maintenance_type_option_api_view,
    create_stock_maintenance_api_view,
    list_stock_maintenance_meta_api_view,
    list_stock_maintenance_api_view,
    stock_maintenance_detail_api_view,
)
from .stock_purchase_api import (
    create_stock_purchase_api_view,
    list_stock_purchases_api_view,
    stock_purchase_item_trace_api_view,
    stock_purchase_detail_api_view,
)
from .stock_purchase_vendor_api import (
    create_stock_purchase_vendor_detail_api_view,
    stock_purchase_vendor_detail_api_view,
)
from .task_api import (
    create_task_api_view,
    download_task_template_api_view,
    import_tasks_excel_api_view,
    list_tasks_api_view,
    task_dashboard_api_view,
    task_detail_api_view,
)
from .task_meta_api import (
    create_activity_option_api_view,
    create_project_status_option_api_view,
    create_task_status_option_api_view,
    list_task_meta_api_view,
)
from .timesheet_api import (
    create_timesheet_api_view,
    download_timesheet_template_api_view,
    import_timesheets_excel_api_view,
    list_timesheet_meta_api_view,
    list_timesheets_api_view,
    timesheet_detail_api_view,
)
from .user_management_api import (
    approve_registration_api_view,
    list_pending_registrations_api_view,
    list_users_api_view,
    user_detail_api_view,
)
from .vendor_api import (
    vendor_api_view,
    vendor_detail_api_view,
    list_vendor_categories_api_view,
    create_vendor_category_api_view,
)
from .customers_api import (
    list_customers_api_view,
    create_customer_api_view,
    customer_detail_api_view,
    check_customer_downstream_api_view,
)
from .project_templates_api import (
    list_project_templates_api_view,
    create_project_template_api_view,
    project_template_detail_api_view,
    check_project_template_downstream_api_view,
    list_quotation_templates_api_view,
    preview_quotation_template_api_view,
    apply_quotation_template_api_view,
    delete_quotation_template_api_view,
    list_costing_templates_api_view,
    preview_costing_template_api_view,
    apply_costing_template_api_view,
    delete_costing_template_api_view,
)

from .stock_manufacture_api import (
    list_stock_manufacture_items_api_view,
    create_stock_manufacture_item_api_view,
    stock_manufacture_item_detail_api_view,
)
from .stock_purchase_status_option_api import list_stock_purchase_status_options_api_view
from .stock_acceptance_api import stock_acceptance_api_view, stock_acceptance_edit_api_view
from .views_cut_optimiser import list_cut_optimiser, create_cut_optimiser, cut_optimiser_detail
from .views_cut_optimiser import list_cut_sizes, cut_size_detail

__all__ = [
    "BaseAuthFormView", "RegisterView", "LoginPageView",
    "csrf_token_view", "register_meta_api_view", "register_api_view", "login_api_view", "logout_api_view",
    "forgot_password_api_view", "reset_password_api_view",
    "list_users_api_view", "user_detail_api_view",
    "list_pending_registrations_api_view", "approve_registration_api_view",
    "list_vendors_api_view", "create_vendor_api_view", "vendor_detail_api_view",
    "list_vendor_categories_api_view", "create_vendor_category_api_view",
    "list_projects_api_view", "list_project_lifecycle_meta_api_view",
    "create_project_api_view", "project_detail_api_view", "project_downstream_check_api_view",
    "project_edit_api_view",
    "create_project_lifecycle_status_option_api_view",
    "list_project_quotations_api_view", "create_project_quotation_item_api_view", "project_quotation_item_detail_api_view", "initiate_quotation_item_retrieval_api_view", "bulk_update_quotation_items_api_view",
    "quotations_api_view", "quotation_detail_api_view", "quotation_items_api_view", "quotation_item_detail_api_view",
    "ProjectQuotationSummaryView",
    "ProjectQuotationItemView",
    "ProjectQuotationView",
    "ProjectQuotationListView",
    "ProjectCostingSummaryView",
    "ProjectCostingItemView",
    "project_costing_api_view",
    "project_costing_detail_api_view",
    "project_costing_downstream_check_api_view",
    "project_costing_edit_api_view",
    "generate_project_costing_api_view",
    "download_costing_items_import_template_api_view",
    "import_costing_items_excel_api_view",
    "project_costing_items_api_view",
    "project_costing_item_detail_api_view",
    "stock_retrieval_api_view",
    "stock_retrieval_item_detail_api_view",
    "stock_return_api_view",
    "stock_return_item_detail_api_view",
    "items_to_order_api_view",
    "place_stock_order_api_view",
    "place_stock_order_meta_api_view",
    "list_placed_stock_orders_api_view",
    "placed_stock_order_detail_api_view",
    "place_stock_order_vendors_api_view",
    "create_place_stock_order_api_view",
    "cancel_placed_stock_order_api_view",
    "list_project_layout_drawings_api_view", "save_project_layout_drawings_api_view",
    "list_layout_drawing_approvals_api_view",
    "list_stock_purchases_api_view", "create_stock_purchase_api_view", "stock_purchase_detail_api_view",
    "stock_purchase_item_trace_api_view",
    "create_stock_purchase_vendor_detail_api_view", "stock_purchase_vendor_detail_api_view",
    "list_stock_maintenance_api_view", "list_stock_maintenance_meta_api_view",
    "create_stock_maintenance_api_view", "stock_maintenance_detail_api_view",
    "create_stock_maintenance_type_option_api_view",
    "list_tasks_api_view", "task_dashboard_api_view", "create_task_api_view", "task_detail_api_view", "import_tasks_excel_api_view", "download_task_template_api_view",
    "list_task_meta_api_view", "create_task_status_option_api_view", "create_project_status_option_api_view",
    "create_activity_option_api_view",
    "list_cdc_team_expense_meta_api_view",
    "list_cdc_team_expenses_api_view",
    "create_cdc_team_expense_api_view",
    "cdc_team_expense_detail_api_view",
    "cdc_team_expense_bulk_update_api_view",
    "create_expense_item_option_api_view",
    "create_expense_status_option_api_view",
    "create_expense_session_option_api_view",
    "import_cdc_team_expenses_excel_api_view",
    "download_cdc_team_expense_template_api_view",
    "list_timesheet_meta_api_view",
    "list_timesheets_api_view", "create_timesheet_api_view", "timesheet_detail_api_view",
    "import_timesheets_excel_api_view", "download_timesheet_template_api_view",
    "list_comments_api_view",
    "create_comment_api_view",
    "comment_detail_api_view",
    "download_comment_attachment_api_view",
    "view_comment_attachment_api_view",
    "delete_comment_attachment_api_view",
    "list_header_notifications_api_view",
    "list_unread_task_notifications_api_view",
    "list_unread_message_notifications_api_view",
    "mark_task_notifications_read_api_view",
    "mark_message_notifications_read_api_view",
    "list_lce_costing_meta_api_view",
    "list_lce_cost_details_api_view",
    "create_lce_cost_detail_api_view",
    "lce_cost_detail_api_view",
    "download_lce_costing_template_api_view",
    "import_lce_costing_excel_api_view",
    "export_lce_costing_excel_api_view",
    "list_lce_cost_details_by_project_api_view",
    "bulk_save_lce_cost_details_api_view",
    "calculate_lce_cost_index_api_view",
    "create_lce_estimate_api_view",
    "create_lce_charge_type_option_api_view",
    "lce_estimate_meta_api_view",
    "check_lce_downstream_api_view",
    "list_lce_estimates_api_view",
    "lce_estimate_record_api_view",
    "lce_items_api_view",
    "lce_purchase_history_api_view",
    "lce_purchase_items_api_view",
    "LCAAddSerializer",
    "create_lca_actuals_api_view",
    "create_lca_charge_type_option_api_view",
    "lca_actuals_meta_api_view",
    "check_lca_delete_api_view",
    "check_lca_downstream_api_view",
    "list_lca_actuals_api_view",
    "lca_actuals_record_api_view",
    "lca_purchase_items_api_view",
    "list_lab_furniture_item_categories_api_view",
    "check_lab_furniture_item_downstream_api_view",
    "create_lab_furniture_item_category_api_view",
    "list_lab_furniture_items_api_view",
    "create_lab_furniture_item_api_view",
    "lab_furniture_item_detail_api_view",
    "item_costing_cost_preview_api_view",
    "list_cut_optimiser", "create_cut_optimiser", "cut_optimiser_detail",
    "list_stock_purchase_status_options_api_view",
    "list_cut_optimiser", "create_cut_optimiser", "cut_optimiser_detail",
    "list_cut_sizes", "cut_size_detail",
    "list_stock_manufacture_items_api_view",
    "create_stock_manufacture_item_api_view",
    "stock_manufacture_item_detail_api_view",
    "stock_acceptance_api_view",
    "stock_acceptance_edit_api_view",
]


def list_vendors_api_view(request):
    return vendor_api_view(request)


def create_vendor_api_view(request):
    return vendor_api_view(request)


