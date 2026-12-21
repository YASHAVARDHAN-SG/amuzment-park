INSERT INTO games (
  id, slug, title, category, controls, instructions,
  duration_seconds, practice_available, config
)
VALUES
  (
    'b0000000-0000-4000-8000-000000000001', 'whack-a-mole', 'Whack-a-Mole',
    'skill', 'Mouse, touch, or keyboard',
    'Hit the moles as they appear. Targets move faster as the round progresses.',
    60, TRUE,
    '{"mode":"skill","difficulty":"rising","round_seconds":60,"pause_available":true,"input_schema":"target-hit-v1"}'::JSONB
  ),
  (
    'b0000000-0000-4000-8000-000000000002', 'balloon-pop', 'Balloon Pop',
    'skill', 'Mouse, touch, or keyboard',
    'Pop balloons for points and avoid hazards. Balloon speed increases during the round.',
    60, TRUE,
    '{"mode":"skill","difficulty":"rising","round_seconds":60,"pause_available":true,"input_schema":"balloon-pop-v1"}'::JSONB
  ),
  (
    'b0000000-0000-4000-8000-000000000003', 'ring-toss', 'Ring Toss',
    'skill', 'Mouse, touch, or keyboard',
    'Aim and release rings onto the targets. Earn more points for harder targets.',
    60, TRUE,
    '{"mode":"skill","difficulty":"rising","round_seconds":60,"pause_available":true,"input_schema":"ring-toss-v1"}'::JSONB
  ),
  (
    'b0000000-0000-4000-8000-000000000004', 'target-shoot', 'Target Shoot',
    'skill', 'Mouse, touch, or keyboard',
    'Hit moving targets while avoiding decoys. Targets become faster and smaller.',
    60, TRUE,
    '{"mode":"skill","difficulty":"rising","round_seconds":60,"pause_available":true,"input_schema":"target-shoot-v1"}'::JSONB
  ),
  (
    'b0000000-0000-4000-8000-000000000005', 'basketball-shootout', 'Basketball Shootout',
    'skill', 'Mouse, touch, or keyboard',
    'Time shots to score baskets. Moving hoops and shorter shot windows add difficulty.',
    60, TRUE,
    '{"mode":"skill","difficulty":"rising","round_seconds":60,"pause_available":true,"input_schema":"basketball-shot-v1"}'::JSONB
  ),
  (
    'b0000000-0000-4000-8000-000000000006', 'memory-match', 'Memory Match',
    'skill', 'Mouse, touch, or keyboard',
    'Reveal and match pairs before time runs out. Later rounds use more cards.',
    60, TRUE,
    '{"mode":"skill","difficulty":"rising","round_seconds":60,"pause_available":true,"input_schema":"memory-match-v1"}'::JSONB
  ),
  (
    'b0000000-0000-4000-8000-000000000007', 'prize-wheel', 'Prize Wheel',
    'luck', 'Mouse, touch, or keyboard',
    'Start a spin and view the server-determined result. The client cannot choose a prize.',
    60, TRUE,
    '{"mode":"luck","round_seconds":60,"pause_available":true,"outcome_source":"server","client_may_submit_outcome":false}'::JSONB
  ),
  (
    'b0000000-0000-4000-8000-000000000008', 'scratch-card', 'Scratch Card',
    'luck', 'Mouse, touch, or keyboard',
    'Reveal the card to see its server-determined result. The client cannot choose a prize.',
    60, TRUE,
    '{"mode":"luck","round_seconds":60,"pause_available":true,"outcome_source":"server","client_may_submit_outcome":false}'::JSONB
  ),
  (
    'b0000000-0000-4000-8000-000000000009', 'claw-machine', 'Claw Machine',
    'luck', 'Mouse, touch, or keyboard',
    'Choose when to lower the claw and view its server-determined result.',
    60, TRUE,
    '{"mode":"luck","round_seconds":60,"pause_available":true,"outcome_source":"server","client_may_submit_outcome":false}'::JSONB
  ),
  (
    'b0000000-0000-4000-8000-000000000010', 'mini-kart-racer', 'Mini Kart Racer',
    'skill', 'Mouse, touch, or keyboard',
    'Steer around obstacles and collect track points. Obstacles become more frequent.',
    60, TRUE,
    '{"mode":"skill","difficulty":"rising","round_seconds":60,"pause_available":true,"input_schema":"kart-control-v1"}'::JSONB
  ),
  (
    'b0000000-0000-4000-8000-000000000011', 'park-trivia', 'Park Trivia',
    'skill', 'Mouse, touch, or keyboard',
    'Answer park trivia questions before time expires. Questions become more challenging.',
    60, TRUE,
    '{"mode":"skill","difficulty":"rising","round_seconds":60,"pause_available":true,"input_schema":"trivia-answer-v1"}'::JSONB
  )
ON CONFLICT (slug) DO NOTHING;

ALTER TABLE reward_challenges
  ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'::JSONB;

INSERT INTO reward_challenges (
  id, slug, title, description, reward_points, config
)
VALUES (
  'b0100000-0000-4000-8000-000000000001',
  'daily-ranked-game',
  'Daily Game Challenge',
  'Complete one ranked game today to earn bonus points.',
  10,
  '{"period":"daily","activity":"ranked_game_completed","target":1,"park_timezone_boundary":true}'::JSONB
)
ON CONFLICT (slug) DO NOTHING;
