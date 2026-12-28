CREATE CONSTRAINT research_note_id IF NOT EXISTS FOR (n:ResearchNote) REQUIRE n.id IS UNIQUE;
