-- 睡眠区間（docs/design.md 3.2 ビュー sleep_sessions）
CREATE VIEW piyolog.sleep_sessions AS
WITH sw AS (
  SELECT child_id, event_id, type, occurred_at,
         lead(type)        OVER w AS next_type,
         lead(event_id)    OVER w AS next_event_id,
         lead(occurred_at) OVER w AS next_at,
         lag(type)         OVER w AS prev_type
  FROM piyolog.events
  WHERE type IN ('Sleep', 'WakeUp') AND deleted_at IS NULL
  WINDOW w AS (PARTITION BY child_id ORDER BY occurred_at, event_id)
)
SELECT child_id,
       event_id AS sleep_event_id,
       CASE WHEN next_type = 'WakeUp' THEN next_event_id END AS wake_event_id,
       occurred_at AS start_at,
       CASE WHEN next_type = 'WakeUp' THEN next_at END AS end_at,
       CASE WHEN next_type = 'WakeUp' THEN round(extract(epoch FROM next_at - occurred_at) / 60)::int END AS duration_min,
       CASE
         WHEN next_type = 'WakeUp' AND next_at - occurred_at <= interval '16 hours' THEN 'closed'
         WHEN next_type = 'WakeUp' THEN 'too_long'
         WHEN next_type IS NULL AND occurred_at > now() - interval '16 hours' THEN 'ongoing'
         ELSE 'unpaired'
       END AS status
FROM sw
WHERE type = 'Sleep'
UNION ALL
SELECT child_id, event_id, NULL, NULL, occurred_at, NULL, 'start_unknown'
FROM sw
WHERE type = 'WakeUp' AND prev_type IS DISTINCT FROM 'Sleep';
--> statement-breakpoint

-- JST日付ごとの集計（docs/design.md 3.2 ビュー daily_summary）
CREATE VIEW piyolog.daily_summary AS
WITH ev AS (
  SELECT child_id, (occurred_at AT TIME ZONE 'Asia/Tokyo')::date AS day, type, value_num, left_sec, right_sec
  FROM piyolog.events
  WHERE deleted_at IS NULL
),
ev_day AS (
  SELECT child_id, day,
         count(*) FILTER (WHERE type IN ('BreastFeeding', 'Formula', 'ExpressedBreastMilk'))::int AS feeding_count,
         count(*) FILTER (WHERE type = 'BreastFeeding')::int AS breast_count,
         sum(coalesce(left_sec, 0) + coalesce(right_sec, 0))
           FILTER (WHERE type = 'BreastFeeding' AND (left_sec IS NOT NULL OR right_sec IS NOT NULL))::int AS breast_sec,
         sum(value_num) FILTER (WHERE type = 'Formula') AS formula_ml,
         sum(value_num) FILTER (WHERE type = 'ExpressedBreastMilk') AS expressed_ml,
         count(*) FILTER (WHERE type = 'Pee')::int AS pee_count,
         count(*) FILTER (WHERE type = 'Poop')::int AS poop_count,
         max(value_num) FILTER (WHERE type = 'Temperature') AS max_temperature
  FROM ev
  GROUP BY child_id, day
),
sleep_parts AS (
  SELECT s.child_id, d::date AS day,
         least(s.end_at, (d + interval '1 day') AT TIME ZONE 'Asia/Tokyo')
           - greatest(s.start_at, d AT TIME ZONE 'Asia/Tokyo') AS part
  FROM piyolog.sleep_sessions s,
       generate_series(date_trunc('day', s.start_at AT TIME ZONE 'Asia/Tokyo'),
                       date_trunc('day', s.end_at AT TIME ZONE 'Asia/Tokyo'),
                       interval '1 day') AS d
  WHERE s.status = 'closed'
),
sleep_day AS (
  SELECT child_id, day, round(sum(extract(epoch FROM part)) / 60)::int AS sleep_min
  FROM sleep_parts
  WHERE part > interval '0'
  GROUP BY child_id, day
)
SELECT coalesce(e.child_id, s.child_id) AS child_id,
       coalesce(e.day, s.day) AS day,
       coalesce(e.feeding_count, 0) AS feeding_count,
       coalesce(e.breast_count, 0) AS breast_count,
       e.breast_sec,
       e.formula_ml,
       e.expressed_ml,
       coalesce(e.pee_count, 0) AS pee_count,
       coalesce(e.poop_count, 0) AS poop_count,
       s.sleep_min,
       e.max_temperature
FROM ev_day e
FULL JOIN sleep_day s ON s.child_id = e.child_id AND s.day = e.day;
