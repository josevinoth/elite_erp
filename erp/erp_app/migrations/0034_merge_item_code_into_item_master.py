from django.db import migrations, models


def copy_item_code_to_item_master(apps, schema_editor):
    LabFurnitureItem = apps.get_model("erp_app", "LabFurnitureItem")
    to_update = []
    for item in LabFurnitureItem.objects.select_related("item_code_ref", "item_name_ref").all():
        code_obj = item.item_code_ref or item.item_name_ref
        name_obj = item.item_name_ref or item.item_code_ref
        if code_obj:
            item.item_code = (code_obj.item_code or "").strip().upper()
            item.selected_lce_estimate_id = code_obj.selected_lce_estimate_id
            item.active_lce_cost = code_obj.active_lce_cost
            if not item.procurement_classification and code_obj.procurement_classification:
                item.procurement_classification = code_obj.procurement_classification
            if not item.business_criticality and code_obj.business_criticality:
                item.business_criticality = code_obj.business_criticality
        if name_obj:
            item.item_name = (name_obj.item_name or "").strip()
        to_update.append(item)

    if to_update:
        LabFurnitureItem.objects.bulk_update(
            to_update,
            [
                "item_code",
                "item_name",
                "selected_lce_estimate_id",
                "active_lce_cost",
                "procurement_classification",
                "business_criticality",
            ],
        )


class Migration(migrations.Migration):

    dependencies = [
        ("erp_app", "0033_auditchangelog"),
    ]

    operations = [
        migrations.AddField(
            model_name="labfurnitureitem",
            name="item_code",
            field=models.CharField(blank=True, max_length=20, null=True),
        ),
        migrations.AddField(
            model_name="labfurnitureitem",
            name="item_name",
            field=models.CharField(blank=True, max_length=255, null=True),
        ),
        migrations.AddField(
            model_name="labfurnitureitem",
            name="selected_lce_estimate_id",
            field=models.IntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="labfurnitureitem",
            name="active_lce_cost",
            field=models.DecimalField(blank=True, decimal_places=3, max_digits=14, null=True),
        ),
        migrations.RunPython(copy_item_code_to_item_master, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="labfurnitureitem",
            name="item_code",
            field=models.CharField(max_length=20, unique=True),
        ),
        migrations.AlterField(
            model_name="labfurnitureitem",
            name="item_name",
            field=models.CharField(max_length=255, unique=True),
        ),
        migrations.AlterModelOptions(
            name="labfurnitureitem",
            options={"ordering": ["item_category__name", "item_name"]},
        ),
        migrations.AlterUniqueTogether(
            name="labfurnitureitem",
            unique_together={("item_name", "item_category")},
        ),
        migrations.RemoveField(
            model_name="labfurnitureitem",
            name="item_code_ref",
        ),
        migrations.RemoveField(
            model_name="labfurnitureitem",
            name="item_name_ref",
        ),
        migrations.DeleteModel(
            name="ItemCodeName",
        ),
    ]
