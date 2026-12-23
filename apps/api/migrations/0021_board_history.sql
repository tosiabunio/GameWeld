-- Historical placement rows retain only their last column, not the card at closure.
ALTER TABLE workboards ADD COLUMN closing_view jsonb;

UPDATE activity a
   SET next = a.next || jsonb_build_object('boardId',c.board_id)
  FROM board_columns c JOIN workboards w ON w.id=c.board_id
 WHERE a.project_id=w.project_id AND a.action='task.moved'
   AND a.next->>'columnId'=c.id::text AND a.next->>'boardId' IS NULL;
