-- ============================================================
-- Thưởng giới thiệu thành SỐ DƯ CHỜ — người mời tự chọn địa chỉ để cộng tháng
-- (docs/MONETIZATION.md §11) — 2026-12-23
--
-- Trước: confirm_payment cộng thẳng 1 tháng vào địa chỉ nguồn (người mời không biết, không chọn được).
-- Giờ: confirm_payment chỉ ghi SỐ DƯ = dòng address_subscriptions note='referral_reward' đề ngày 1970
-- (không bao giờ còn hạn — cùng khuôn số dư quà 20261222). Chủ quán thấy ở "Việc cần làm" của /addresses
-- rồi chọn địa chỉ → use_referral_reward cộng 1 tháng nối tiếp vào địa chỉ đó.
--
-- Số dư ghi trên địa chỉ nguồn; nguồn đã xoá mềm (deleted_at) thì ghi sang địa chỉ còn sống của cùng chủ,
-- chủ hết địa chỉ thì bỏ (không còn quán nào để cộng). Dòng thưởng đã cộng ngày trước bản này giữ nguyên.
--
-- confirm_payment: GIỮ NGUYÊN kill switch + idempotent + gia hạn nối tiếp + cờ dedup + loại self-referral +
-- grants (chỉ service_role); chỉ ĐỔI phần ghi thưởng. Ownership guard của use_referral_reward theo khuôn
-- use_setup_gift (admin OR manager_id = auth_owner_id; auth.uid() IS NULL thì bỏ qua).
--
-- ⚠️ PROD + DEV CHUNG 1 DB. IDEMPOTENT.
-- ============================================================
BEGIN;

CREATE OR REPLACE FUNCTION confirm_payment(
    p_reference   TEXT,
    p_amount      INT,
    p_sepay_tx_id TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_intent   payment_intents%ROWTYPE;
    v_addr_ids UUID[];
    v_addr     UUID;
    v_from     DATE;
    v_to       DATE;
    v_each     INT;
    v_ref_src  UUID;   -- địa chỉ nguồn (người mời) của v_addr
    v_bal_addr UUID;   -- địa chỉ nhận số dư thưởng (nguồn, hoặc địa chỉ còn sống của cùng chủ)
BEGIN
    -- Server kill switch (§9): OFF → không ghi gì cả.
    IF NOT EXISTS (
        SELECT 1 FROM app_config
        WHERE key = 'monetization_enabled' AND value = 'true'
    ) THEN
        RETURN 'monetization_disabled';
    END IF;

    -- Idempotent: webhook retry cùng tx → đã ghi nhận rồi.
    IF p_sepay_tx_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM payment_intents WHERE sepay_tx_id = p_sepay_tx_id
    ) THEN
        RETURN 'duplicate';
    END IF;

    -- Khoá intent pending để tránh race 2 webhook cùng reference.
    SELECT * INTO v_intent
      FROM payment_intents
     WHERE reference = p_reference AND status = 'pending'
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN 'no_pending_intent';
    END IF;

    IF v_intent.expires_at < now() THEN
        UPDATE payment_intents SET status = 'expired' WHERE id = v_intent.id;
        RETURN 'expired';
    END IF;

    -- Thiếu tiền → không tự cộng, để admin đối soát. Dư tiền → chấp nhận.
    IF p_amount < v_intent.amount THEN
        UPDATE payment_intents
           SET status = 'manual_review', sepay_tx_id = p_sepay_tx_id
         WHERE id = v_intent.id;
        RETURN 'amount_mismatch';
    END IF;

    v_addr_ids := COALESCE(v_intent.address_ids, ARRAY[v_intent.address_id]);
    v_each := (v_intent.amount / GREATEST(array_length(v_addr_ids, 1), 1))::int;

    -- Gia hạn nối tiếp (§4) cho từng chi nhánh — khớp admin_set_subscription.
    FOREACH v_addr IN ARRAY v_addr_ids LOOP
        SELECT COALESCE(MAX(valid_to), CURRENT_DATE - 1) + 1
          INTO v_from
          FROM address_subscriptions
         WHERE address_id = v_addr AND tier = 'all';

        IF v_from < CURRENT_DATE THEN
            v_from := CURRENT_DATE;
        END IF;

        v_to := (v_from + (v_intent.months || ' months')::interval)::date;

        INSERT INTO address_subscriptions
            (address_id, tier, valid_from, valid_to, months, amount_paid, payment_intent_id, note)
        VALUES
            (v_addr, 'all', v_from, v_to, v_intent.months, v_each, v_intent.id, 'paid');

        -- ── Referral reward (§11) ──────────────────────────────────────────────
        -- Claim NGUYÊN TỬ: UPDATE ... WHERE referral_rewarded_at IS NULL khoá hàng
        -- + chỉ 1 transaction match được → chống double-reward khi 2 webhook cùng
        -- địa chỉ chạy song song. Có nguồn (referred_from) + chưa thưởng → ghi số dư
        -- cho người mời. Renew sau (đã có cờ) hoặc nguồn đã xoá (SET NULL) → bỏ qua.
        -- Cờ vẫn set kể cả self-referral → đánh dấu "đã xét, không thưởng lại".
        UPDATE addresses
           SET referral_rewarded_at = now()
         WHERE id = v_addr
           AND referral_rewarded_at IS NULL
           AND referred_from_address_id IS NOT NULL
        RETURNING referred_from_address_id INTO v_ref_src;

        -- Loại self-referral: nguồn và đích cùng 1 chủ → không thưởng (chỉ thưởng
        -- khi giới thiệu chủ KHÁC). IS DISTINCT FROM an toàn với NULL.
        IF FOUND AND v_ref_src IS NOT NULL
           AND (SELECT manager_id FROM addresses WHERE id = v_ref_src)
               IS DISTINCT FROM
               (SELECT manager_id FROM addresses WHERE id = v_addr)
        THEN
            -- Số dư nằm trên địa chỉ còn sống của chủ nguồn (ưu tiên chính nguồn): nguồn đã xoá mềm thì
            -- "Việc cần làm" không còn thấy nó → số dư mất. Chủ hết địa chỉ → v_bal_addr NULL → bỏ.
            SELECT a.id INTO v_bal_addr
              FROM addresses a
             WHERE a.manager_id = (SELECT manager_id FROM addresses WHERE id = v_ref_src)
               AND a.deleted_at IS NULL
             ORDER BY (a.id = v_ref_src) DESC, a.created_at
             LIMIT 1;

            IF v_bal_addr IS NOT NULL THEN
                INSERT INTO address_subscriptions
                    (address_id, tier, valid_from, valid_to, months, amount_paid, note)
                VALUES
                    (v_bal_addr, 'all', DATE '1970-01-01', DATE '1970-01-01', 1, 0, 'referral_reward');
            END IF;
        END IF;
    END LOOP;

    UPDATE payment_intents
       SET status = 'paid', paid_at = now(), sepay_tx_id = p_sepay_tx_id
     WHERE id = v_intent.id;

    RETURN 'ok';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirm_payment(TEXT, INT, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.confirm_payment(TEXT, INT, TEXT) FROM anon;
REVOKE EXECUTE ON FUNCTION public.confirm_payment(TEXT, INT, TEXT) FROM authenticated;
GRANT  EXECUTE ON FUNCTION public.confirm_payment(TEXT, INT, TEXT) TO service_role;

-- Dùng 1 số dư thưởng cho địa chỉ p_address_id: lấy 1 dòng chưa dùng của CÙNG CHỦ (nằm trên địa chỉ nào cũng được),
-- chuyển sang địa chỉ này với 30 ngày nối tiếp sau gói đang có. Trả valid_to mới.
CREATE OR REPLACE FUNCTION public.use_referral_reward(p_address_id uuid)
RETURNS date
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_owner uuid;
    v_from  date;
    v_to    date;
BEGIN
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM addresses
        WHERE id = p_address_id
          AND (public.is_admin_auth(auth.uid()) OR manager_id = public.auth_owner_id(auth.uid()))
    ) THEN
        RAISE EXCEPTION 'Permission denied for address %', p_address_id USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- Khoá địa chỉ đích: 2 lần bấm đua nhau cùng địa chỉ mà không khoá sẽ cùng tính 1 v_from → 2 tháng chồng nhau.
    SELECT manager_id INTO v_owner FROM addresses WHERE id = p_address_id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Không tìm thấy địa chỉ';
    END IF;

    -- CURRENT_DATE (UTC) như get_address_entitlement / use_setup_gift: ghi ngày VN thì 0h–7h sáng bị khoá tới 7h.
    SELECT GREATEST(CURRENT_DATE, MAX(valid_to) + 1) INTO v_from
    FROM address_subscriptions WHERE address_id = p_address_id;
    v_to := v_from + 29;

    -- Điều kiện valid_to = 1970 ngay trong UPDATE + SKIP LOCKED: bấm 2 lần chỉ ăn 2 số dư KHÁC nhau (hoặc 1 lần nếu chỉ có 1).
    UPDATE address_subscriptions
       SET address_id = p_address_id, valid_from = v_from, valid_to = v_to, gift_used_at = now()
     WHERE id = (
        SELECT s.id
          FROM address_subscriptions s
          JOIN addresses a ON a.id = s.address_id
         WHERE s.note = 'referral_reward' AND s.valid_to = DATE '1970-01-01' AND a.manager_id = v_owner
         ORDER BY s.created_at
         LIMIT 1
         FOR UPDATE OF s SKIP LOCKED
     );
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Không còn thưởng giới thiệu để dùng';
    END IF;
    RETURN v_to;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.use_referral_reward(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.use_referral_reward(uuid) TO authenticated;

-- Ghi nguồn giới thiệu từ link /login?ref=MÃ: chỉ trả địa chỉ nguồn của mã (nhẹ hơn get_shared_config, vốn kéo cả menu).
-- CỐ Ý không xét expires_at: mã 30 ngày chỉ giới hạn việc CHÉP CẤU HÌNH (get_shared_config vẫn xét hạn); link giới thiệu đã gửi
-- vào chat thì người nhận bấm lúc nào cũng phải tính cho người mời. Mã là bí mật duy nhất, như get_shared_config.
CREATE OR REPLACE FUNCTION public.resolve_share_code(p_code text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT source_address_id FROM address_share_codes WHERE code = upper(btrim(p_code)) LIMIT 1
$$;

REVOKE EXECUTE ON FUNCTION public.resolve_share_code(text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.resolve_share_code(text) TO authenticated;

-- Xoá mềm địa chỉ đang giữ số dư thưởng → chuyển số dư sang địa chỉ còn sống của cùng chủ ("Việc cần làm" chỉ thấy địa chỉ còn sống,
-- không chuyển thì số dư kẹt). Chủ hết địa chỉ thì để nguyên. Hàm trigger → chỉ trigger gọi, revoke cả authenticated.
CREATE OR REPLACE FUNCTION public.move_referral_rewards_on_address_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_to uuid;
BEGIN
    SELECT a.id INTO v_to
      FROM addresses a
     WHERE a.manager_id = NEW.manager_id AND a.deleted_at IS NULL AND a.id <> NEW.id
     ORDER BY a.created_at
     LIMIT 1;

    IF v_to IS NOT NULL THEN
        UPDATE address_subscriptions
           SET address_id = v_to
         WHERE address_id = NEW.id AND note = 'referral_reward' AND valid_to = DATE '1970-01-01';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.move_referral_rewards_on_address_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_move_referral_rewards ON addresses;
CREATE TRIGGER trg_move_referral_rewards
    AFTER UPDATE OF deleted_at ON addresses
    FOR EACH ROW
    WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
    EXECUTE FUNCTION public.move_referral_rewards_on_address_delete();

-- Một lần: số dư đã kẹt trên địa chỉ xoá mềm (nếu có) → chuyển sang địa chỉ còn sống của cùng chủ.
UPDATE address_subscriptions s
   SET address_id = t.alive
  FROM (
      SELECT d.id AS dead,
             (SELECT a.id FROM addresses a
               WHERE a.manager_id = d.manager_id AND a.deleted_at IS NULL
               ORDER BY a.created_at LIMIT 1) AS alive
        FROM addresses d
       WHERE d.deleted_at IS NOT NULL
  ) t
 WHERE s.address_id = t.dead AND t.alive IS NOT NULL
   AND s.note = 'referral_reward' AND s.valid_to = DATE '1970-01-01';

COMMIT;
