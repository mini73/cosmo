def subscription_request(send, payload, usage_scope, included_only, credits_disabled, auto_buy_disabled):
    """Cost gate only. Account evidence comes from the trusted composition root."""
    if not all(flag is True for flag in
               (usage_scope, included_only, credits_disabled, auto_buy_disabled)):
        raise PermissionError("구독 사용 권한 또는 추가 비용 차단을 확인할 수 없습니다.")
    return send(payload)
