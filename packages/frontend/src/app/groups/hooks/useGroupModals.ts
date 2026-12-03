import { useState } from 'react';
import type { Group } from '@cold-storage/contracts';

export interface GroupMoveState {
  sourceGroup: Group;
  grnIds: string[];
}

export function useGroupModals() {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [detailGroup, setDetailGroup] = useState<Group | null>(null);
  const [editGroup, setEditGroup] = useState<Group | null>(null);
  const [assignGroup, setAssignGroup] = useState<Group | null>(null);
  const [deleteGroup, setDeleteGroup] = useState<Group | null>(null);
  const [moveState, setMoveState] = useState<GroupMoveState | null>(null);

  return {
    isCreateOpen,
    setIsCreateOpen,
    detailGroup,
    setDetailGroup,
    editGroup,
    setEditGroup,
    assignGroup,
    setAssignGroup,
    deleteGroup,
    setDeleteGroup,
    moveState,
    setMoveState,
  };
}

export type GroupModalsState = ReturnType<typeof useGroupModals>;
