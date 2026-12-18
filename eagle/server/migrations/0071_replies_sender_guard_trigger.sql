-- Part of #2486 (accounts one record, Task 4 defect D1). The reply-sender trigger returns, using the 0070 functions (reply_sender_ok): after 0070 was
-- live, its probes passed on eagleeye in a rolled-back transaction (agent@ nulled, a person-less item and a +tag/display-name sender keep their outcome).
create trigger replies_sender_guard before insert or update of outcome, sender on replies
  for each row execute function reply_sender_guard();
