import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND_APP_DIR = path.resolve(__dirname, '../../app');

const LAZY_MODAL_SPECS = [
  { file: 'grns/components/GrnPageModals.tsx', modals: ['CreateGrnModal', 'GrnDetailModal', 'GrnSortingModal', 'InternalMovementModal', 'UpdateLoanStatusModal'] },
  { file: 'rent/components/RentPageModals.tsx', modals: ['CollectPaymentModal', 'RentHistoryModal'] },
  { file: 'grn-stock/page.tsx', modals: ['GrnStockMovementModal'] },
  { file: 'bonds/page.tsx', modals: ['BondDetailsModal'] },
  { file: 'groups/components/GroupModals.tsx', modals: ['AssignGrnsModal', 'CreateGroupModal', 'DeleteGroupConfirmModal', 'GroupDetailModal', 'MoveGrnsModal', 'RenameGroupModal'] },
  { file: 'commodities/components/CommodityModals.tsx', modals: ['CommodityFormModal', 'CommodityRatesModal'] },
  { file: 'users/components/UserLifecycleModals.tsx', modals: ['EditUserModal', 'ProvisionUserModal', 'ResetPasswordModal'] },
  { file: 'users/components/RolesSection.tsx', modals: ['RoleFormModal'] },
  { file: 'customers/page.tsx', modals: ['CustomerFormModal'] },
  { file: 'audit/page.tsx', modals: ['AuditDetailModal'] },
  { file: 'settings/components/FacilitySection.tsx', modals: ['FacilityFormModal'] },
];

describe('Heavy modal lazy-loading integrity', () => {
  it('loads heavy modal components via next/dynamic (ssr: false) only when conditionally opened', () => {
    for (const spec of LAZY_MODAL_SPECS) {
      const source = fs.readFileSync(path.join(FRONTEND_APP_DIR, spec.file), 'utf-8');
      expect(source).toContain("import dynamic from 'next/dynamic';");

      for (const modal of spec.modals) {
        expect(source).not.toMatch(new RegExp(`^import\\s+\\{[^}]*\\b${modal}\\b`, 'm'));
        expect(source).toMatch(new RegExp(`const\\s+${modal}\\s*=\\s*dynamic\\(`));
        expect(source).toContain('{ ssr: false }');
        expect(source).toMatch(new RegExp(`&&\\s*(?:\\n\\s*)?\\(?\\s*<${modal}\\b`));
      }
    }
  });
});
