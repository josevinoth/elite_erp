from django.conf import settings
from django.db import models

from ..utils import normalize_text
from .cut_optimiser import UOM
from .item_category import ItemCategory
from .item_type_mod import ItemType_info


class LabFurnitureItem(models.Model):
    PROCUREMENT_CLASSIFICATION_CHOICES = [
        ("OMAN", "OMAN"),
        ("UAE", "UAE"),
        ("IMP", "IMP"),
    ]
    BUSINESS_CRITICALITY_CHOICES = [
        ("VIP", "VIP"),
        ("CRITICAL", "CRITICAL"),
        ("NON CRITICAL", "NON CRITICAL"),
        ("UNDESIRED", "UNDESIRED"),
    ]

    item_code = models.CharField(max_length=20, unique=True)
    item_name = models.CharField(max_length=255, unique=True)
    item_category = models.ForeignKey(
        ItemCategory,
        on_delete=models.PROTECT,
        related_name="items",
    )
    uom = models.ForeignKey(UOM, on_delete=models.PROTECT, null=True, blank=True, related_name="lab_furniture_items_uom")
    item_type = models.ForeignKey(ItemType_info, on_delete=models.PROTECT, default=1, related_name="lab_furniture_items_type")
    procurement_classification = models.CharField(
        max_length=20,
        blank=True,
        default="",
        choices=PROCUREMENT_CLASSIFICATION_CHOICES,
    )
    business_criticality = models.CharField(
        max_length=30,
        blank=True,
        default="",
        choices=BUSINESS_CRITICALITY_CHOICES,
    )
    selected_lce_estimate_id = models.IntegerField(null=True, blank=True)
    active_lce_cost = models.DecimalField(max_digits=14, decimal_places=3, null=True, blank=True)
    length = models.DecimalField(max_digits=12, decimal_places=1, default=0)
    width = models.DecimalField(max_digits=12, decimal_places=1, default=0)
    height = models.DecimalField(max_digits=12, decimal_places=1, default=0)
    volume = models.DecimalField(max_digits=14, decimal_places=1, default=0)
    recommended_free_stock_qty = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    warning_alert_qty = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    to_order_qty = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    to_order_qty_including_free_stock = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    physical_plus_ordered_qty = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    physical_qty = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    ordered_qty = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    total_reqd = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="updated_lab_furniture_items",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["item_category__name", "item_name"]
        unique_together = [("item_name", "item_category")]

    def __str__(self):
        return f"{self.item_code} - {self.item_name}"

    def save(self, *args, **kwargs):
        self.item_code = normalize_text(self.item_code).upper()
        self.item_name = normalize_text(self.item_name)
        if self.procurement_classification:
            self.procurement_classification = normalize_text(self.procurement_classification).upper()
        if self.business_criticality:
            self.business_criticality = normalize_text(self.business_criticality).upper()

        self.volume = (self.length or 0) * (self.width or 0) * (self.height or 0)
        self.physical_plus_ordered_qty = (self.physical_qty or 0) + (self.ordered_qty or 0)
        self.to_order_qty = (self.total_reqd or 0) - self.physical_plus_ordered_qty
        self.to_order_qty_including_free_stock = (
            (self.total_reqd or 0) + (self.recommended_free_stock_qty or 0) - self.physical_plus_ordered_qty
        )
        super().save(*args, **kwargs)
