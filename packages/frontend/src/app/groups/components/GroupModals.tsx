'use client';

import React from 'react';
import type { Customer, Group } from '@cold-storage/contracts';
import type { GroupModalsState } from '../hooks/useGroupModals';
import { AssignGrnsModal } from './AssignGrnsModal';
import { CreateGroupModal } from './CreateGroupModal';
import { DeleteGroupConfirmModal } from './DeleteGroupConfirmModal';
import { GroupDetailModal } from './GroupDetailModal';
import { MoveGrnsModal } from './MoveGrnsModal';
import { RenameGroupModal } from './RenameGroupModal';

interface GroupModalsProps {
  selectedFacilityId: string | null;
  customers: Customer[];
  groups: Group[];
  canManage: boolean;
  modals: GroupModalsState;
  onRefresh: () => void;
}

export function GroupModals({
  selectedFacilityId,
  customers,
  groups,
  canManage,
  modals,
  onRefresh,
}: GroupModalsProps) {
  if (!selectedFacilityId) return null;

  return (
    <>
      {modals.isCreateOpen && (
        <CreateGroupModal
          selectedFacilityId={selectedFacilityId}
          customers={customers}
          onClose={() => modals.setIsCreateOpen(false)}
          onSuccess={() => { modals.setIsCreateOpen(false); onRefresh(); }}
        />
      )}
      {modals.editGroup && (
        <RenameGroupModal
          selectedFacilityId={selectedFacilityId}
          group={modals.editGroup}
          onClose={() => modals.setEditGroup(null)}
          onSuccess={() => { modals.setEditGroup(null); onRefresh(); }}
        />
      )}
      {modals.assignGroup && (
        <AssignGrnsModal
          selectedFacilityId={selectedFacilityId}
          group={modals.assignGroup}
          onClose={() => modals.setAssignGroup(null)}
          onSuccess={() => { modals.setAssignGroup(null); onRefresh(); }}
        />
      )}
      {modals.detailGroup && (
        <GroupDetailModal
          selectedFacilityId={selectedFacilityId}
          group={modals.detailGroup}
          canManage={canManage}
          onClose={() => modals.setDetailGroup(null)}
          onAssignMore={() => {
            const target = modals.detailGroup;
            modals.setDetailGroup(null);
            modals.setAssignGroup(target);
          }}
          onMoveGrn={(grnId) => {
            const target = modals.detailGroup;
            modals.setDetailGroup(null);
            if (target) modals.setMoveState({ sourceGroup: target, grnIds: [grnId] });
          }}
          onRefreshParent={onRefresh}
        />
      )}
      {modals.moveState && (
        <MoveGrnsModal
          selectedFacilityId={selectedFacilityId}
          sourceGroup={modals.moveState.sourceGroup}
          grnIds={modals.moveState.grnIds}
          availableGroups={groups}
          onClose={() => modals.setMoveState(null)}
          onSuccess={() => { modals.setMoveState(null); onRefresh(); }}
        />
      )}
      {modals.deleteGroup && (
        <DeleteGroupConfirmModal
          selectedFacilityId={selectedFacilityId}
          group={modals.deleteGroup}
          onClose={() => modals.setDeleteGroup(null)}
          onSuccess={() => { modals.setDeleteGroup(null); onRefresh(); }}
        />
      )}
    </>
  );
}
