-- 仅保存脱敏标签；完整手机号仅在单次短信请求内存中使用。
ALTER TABLE login_challenges ADD COLUMN masked_phone TEXT;
