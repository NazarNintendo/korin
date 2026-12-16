CREATE CONSTRAINT person_id IF NOT EXISTS FOR (p:Person) REQUIRE p.id IS UNIQUE;
CREATE CONSTRAINT state_id IF NOT EXISTS FOR (s:KorinState) REQUIRE s.id IS UNIQUE;
CREATE CONSTRAINT migration_version IF NOT EXISTS FOR (m:KorinMigration) REQUIRE m.version IS UNIQUE;
CREATE CONSTRAINT parent_id IF NOT EXISTS FOR ()-[r:PARENT_OF]-() REQUIRE r.id IS UNIQUE;
CREATE CONSTRAINT partner_id IF NOT EXISTS FOR ()-[r:PARTNER_OF]-() REQUIRE r.id IS UNIQUE;
CREATE TEXT INDEX person_search IF NOT EXISTS FOR (p:Person) ON (p.search_name);
MERGE (s:KorinState {id: 'archive'}) ON CREATE SET s.revision = 0;
