MATCH (s:KorinState {id: 'archive'})
SET s.revision = s.revision + 1
WITH s
MATCH (p:Person)
WHERE p.sex IS NULL
SET p.sex = 'male';
