-- 場所の公開リンクの合言葉（区切り 13）。無ければ NULL。持ち主が後から URL を写せるよう、そのまま持つ（読むことしかできない合言葉）
ALTER TABLE places
  ADD COLUMN share_token CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD UNIQUE KEY uq_places_share_token (share_token)
