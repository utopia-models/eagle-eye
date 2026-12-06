-- utopia-models/knowledge#19850: campaign 4 is videos only (the owner 2026-11-26: "the only thing we post are videos"), so the
-- free-writing hunt added in 0015 is the videos hunt. It holds no cards yet.
update hunt_types set key = 'videos', label = 'Videos (YouTube)'
where key = 'free_writing' and not exists (select 1 from hunt_items i where i.hunt_type_id = hunt_types.id);
