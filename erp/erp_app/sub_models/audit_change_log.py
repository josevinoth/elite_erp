from django.db import models


class AuditChangeLog(models.Model):
    model_name = models.CharField(max_length=100, db_index=True)
    object_id = models.CharField(max_length=64, db_index=True)
    field_name = models.CharField(max_length=150)
    old_value = models.TextField(blank=True, default="")
    new_value = models.TextField(blank=True, default="")
    updated_by = models.CharField(max_length=150, blank=True, default="")
    updated_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-updated_at", "-id"]
        indexes = [
            models.Index(fields=["model_name", "object_id", "-updated_at"]),
        ]

    def __str__(self):
        return f"{self.model_name}#{self.object_id} {self.field_name}: {self.old_value} -> {self.new_value}"
