'use client';

import React from 'react';
import { Plus } from 'lucide-react';
import { Button, FeedbackStates, FilterToolbar, PageHeader } from '@/components/ui';
import { EMPTY_MESSAGES, ERROR_TITLES, LOADING_LABELS, noMatchMessage } from '@/components/ui/stateCopy';
import { useFacility } from '@/context/FacilityContext';
import { usePermissions } from '@/hooks/usePermissions';
import { GroupModals } from './components/GroupModals';
import { GroupTable } from './components/GroupTable';
import { useGroupModals } from './hooks/useGroupModals';
import { useGroupsData } from './hooks/useGroupsData';
import styles from './page.module.css';

export default function GroupsPage() {
  const { hasPermission } = usePermissions();
  const { selectedFacilityId } = useFacility();
  const data = useGroupsData(selectedFacilityId);
  const modals = useGroupModals();
  const canManage = hasPermission('group:manage');
  const canDelete = hasPermission('group:delete');

  return (
    <div className={styles.page}>
      <PageHeader
        title="Groups of Goods"
        actions={
          canManage && selectedFacilityId ? (
            <Button id="create-group-header-btn" variant="primary" onClick={() => modals.setIsCreateOpen(true)} leftIcon={<Plus size={16} aria-hidden="true" />}>
              Create Group
            </Button>
          ) : undefined
        }
      />

      {!selectedFacilityId ? (
        <FeedbackStates.Empty message={EMPTY_MESSAGES.noFacilityGroups} />
      ) : (
        <>
          <FilterToolbar
            searchValue={data.searchTerm}
            onSearchChange={data.setSearchTerm}
            searchPlaceholder="Search groups by name…"
            searchAriaLabel="Search groups"
            onReset={() => data.setSearchTerm('')}
            hasActiveFilters={Boolean(data.searchTerm)}
          />

          {data.loading ? (
            <FeedbackStates.Loading label={LOADING_LABELS.groups} />
          ) : data.error ? (
            <FeedbackStates.Error title={ERROR_TITLES.groups} message={data.error} onRetry={() => void data.fetchGroups()} />
          ) : data.groups.length === 0 ? (
            data.searchTerm ? (
              <FeedbackStates.Empty message={noMatchMessage('groups', data.searchTerm)} />
            ) : (
              <FeedbackStates.Empty
                message={EMPTY_MESSAGES.groupsEmpty}
                action={canManage ? { id: 'empty-add-group-btn', label: '+ Create Group', onClick: () => modals.setIsCreateOpen(true) } : undefined}
              />
            )
          ) : (
            <GroupTable
              groups={data.groups}
              canManage={canManage}
              canDelete={canDelete}
              page={data.page}
              pageSize={data.pageSize}
              totalPages={data.totalPages}
              totalGroups={data.totalGroups}
              onPageChange={data.setPage}
              onViewDetails={modals.setDetailGroup}
              onEdit={modals.setEditGroup}
              onAssign={modals.setAssignGroup}
              onDelete={modals.setDeleteGroup}
            />
          )}
        </>
      )}

      <GroupModals
        selectedFacilityId={selectedFacilityId}
        customers={data.customers}
        groups={data.groups}
        canManage={canManage}
        modals={modals}
        onRefresh={() => void data.fetchGroups()}
      />
    </div>
  );
}
