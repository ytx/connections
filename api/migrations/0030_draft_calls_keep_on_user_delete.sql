-- 利用者が消えても（退会、片付け）、下書きの回数の行は残す。全体の 1 日の上限が、費用の止めであり続けるように（区切り 12）
-- 同じ名前の付け直しは、1 つの ALTER では断られる（MySQL 8.4 の 1826）ので、新しい制約は名前を替える
ALTER TABLE draft_calls
  DROP FOREIGN KEY fk_draft_calls_user,
  MODIFY user_id BIGINT UNSIGNED NULL,
  ADD CONSTRAINT fk_draft_calls_user_keep FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
