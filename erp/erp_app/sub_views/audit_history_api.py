from django.http import JsonResponse
from django.views.decorators.http import require_GET

from ..sub_models.audit_change_log import AuditChangeLog


@require_GET
def audit_history_api_view(request):
    if not request.user.is_authenticated:
        return JsonResponse({"message": "Authentication required."}, status=401)

    model_param = str(request.GET.get("model") or "").strip()
    object_id = str(request.GET.get("object_id") or "").strip()
    if not model_param or not object_id:
        return JsonResponse({"history": []})

    model_names = [m.strip() for m in model_param.split(",") if m.strip()]
    rows = AuditChangeLog.objects.filter(
        model_name__in=model_names,
        object_id=object_id,
    ).order_by("-updated_at", "-id")[:200]

    history = [
        {
            "id": row.pk,
            "field_name": row.field_name,
            "old_value": row.old_value or "—",
            "new_value": row.new_value or "—",
            "updated_by": row.updated_by or "—",
            "updated_at": row.updated_at.isoformat() if row.updated_at else "",
            "updated_on": row.updated_at.strftime("%d-%m-%Y %H:%M") if row.updated_at else "",
        }
        for row in rows
    ]
    return JsonResponse({"history": history})
