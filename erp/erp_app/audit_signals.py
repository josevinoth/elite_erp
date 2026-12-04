import threading
from django.db.models.signals import pre_save, post_save
from django.dispatch import receiver

_thread_locals = threading.local()

IGNORED_MODELS = {
    "AuditChangeLog",
    "Session",
    "LogEntry",
    "Migration",
    "ContentType",
    "Permission",
}

IGNORED_FIELDS = {
    "id",
    "pk",
    "created_at",
    "updated_at",
    "updated_on",
    "password",
    "last_login",
}


class AuditUserMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        _thread_locals.user = getattr(request, "user", None)
        try:
            return self.get_response(request)
        finally:
            _thread_locals.user = None


def _get_actor_username(instance):
    user_obj = getattr(instance, "updated_by", None)
    if user_obj is not None:
        if hasattr(user_obj, "username"):
            return user_obj.username
        if isinstance(user_obj, str) and user_obj.strip():
            return user_obj.strip()
    req_user = getattr(_thread_locals, "user", None)
    if req_user is not None and getattr(req_user, "is_authenticated", False):
        return getattr(req_user, "username", "") or str(req_user)
    return ""


def _format_field_value(instance, field):
    try:
        if field.is_relation and getattr(field, "many_to_one", False):
            rel_obj = getattr(instance, field.name, None)
            if rel_obj is None:
                return ""
            return str(rel_obj)
        val = getattr(instance, field.attname, None)
        if val is None:
            return ""
        return str(val)
    except Exception:
        return ""


def _canonical_model_name(sender):
    opts = sender._meta
    if getattr(opts, "proxy", False) and opts.concrete_model is not None:
        return opts.concrete_model.__name__
    return sender.__name__


@receiver(pre_save)
def audit_pre_save(sender, instance, **kwargs):
    if sender._meta.app_label != "erp_app":
        return
    if sender.__name__ in IGNORED_MODELS:
        return
    if not instance.pk:
        instance._audit_old_values = None
        return
    try:
        old_obj = sender.objects.filter(pk=instance.pk).first()
    except Exception:
        old_obj = None
    if not old_obj:
        instance._audit_old_values = None
        return

    old_values = {}
    for field in sender._meta.concrete_fields:
        if field.name in IGNORED_FIELDS or field.attname in IGNORED_FIELDS:
            continue
        old_values[field.name] = _format_field_value(old_obj, field)
    instance._audit_old_values = old_values


@receiver(post_save)
def audit_post_save(sender, instance, created, **kwargs):
    if sender._meta.app_label != "erp_app":
        return
    if sender.__name__ in IGNORED_MODELS:
        return
    if not instance.pk:
        return

    from .sub_models.audit_change_log import AuditChangeLog

    model_name = _canonical_model_name(sender)
    actor = _get_actor_username(instance)
    old_values = getattr(instance, "_audit_old_values", None)
    logs = []

    if created or old_values is None:
        logs.append(
            AuditChangeLog(
                model_name=model_name,
                object_id=str(instance.pk),
                field_name="Record Created",
                old_value="—",
                new_value=str(instance)[:500] or f"ID #{instance.pk}",
                updated_by=actor,
            )
        )
    else:
        for field in sender._meta.concrete_fields:
            if field.name in IGNORED_FIELDS or field.attname in IGNORED_FIELDS:
                continue
            old_val = old_values.get(field.name, "")
            new_val = _format_field_value(instance, field)
            if old_val != new_val:
                label = str(getattr(field, "verbose_name", field.name) or field.name).replace("_", " ").title()
                logs.append(
                    AuditChangeLog(
                        model_name=model_name,
                        object_id=str(instance.pk),
                        field_name=label,
                        old_value=old_val,
                        new_value=new_val,
                        updated_by=actor,
                    )
                )

    if logs:
        try:
            AuditChangeLog.objects.bulk_create(logs)
        except Exception:
            pass
