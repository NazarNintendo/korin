MATCH (s:KorinState {id: 'archive'})
SET s.revision = s.revision + 1
WITH s
MATCH (p:Person)
WHERE p.verification_status IS NULL
SET p.verification_status = 'real';
