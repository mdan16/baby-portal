-- 訂正の履歴は追記だけ（docs/design.md 6.7.1）。health の既定は portal に SELECT / INSERT / UPDATE
REVOKE UPDATE ON health.record_revisions FROM portal;
