import type React from 'react';
import {
  ArrowUpDown,
  Boxes,
  Database,
  Layers,
  LayoutDashboard,
  Link2,
  PackageSearch,
  Receipt,
  Settings,
  ShieldCheck,
  Truck,
  UserCog,
  Users,
  Warehouse,
} from 'lucide-react';
import type { PermissionKey } from '@cold-storage/contracts';

export interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  permission: PermissionKey;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Operations',
    items: [
      { href: '/', label: 'Dashboard', icon: LayoutDashboard, permission: 'dashboard:view' },
      { href: '/grns', label: 'Inward of Goods', icon: Warehouse, permission: 'grn:view' },
      { href: '/deliveries', label: 'Outward of Goods', icon: Truck, permission: 'delivery:view' },
      { href: '/groups', label: 'Groups', icon: Layers, permission: 'group:view' },
      { href: '/grn-stock', label: 'GRN Stock', icon: PackageSearch, permission: 'grn:view' },
      { href: '/bonds', label: 'Bonds', icon: Link2, permission: 'grn:view' },
      { href: '/rent', label: 'Rent Billing', icon: Receipt, permission: 'rent:view' },
    ],
  },
  {
    title: 'Master Data',
    items: [
      { href: '/customers', label: 'Customers', icon: Users, permission: 'customer:view' },
      { href: '/commodities', label: 'Commodities', icon: Boxes, permission: 'commodity:view' },
    ],
  },
  {
    title: 'Administration',
    items: [
      { href: '/settings', label: 'System Settings', icon: Settings, permission: 'settings:manage' },
      { href: '/import-export', label: 'Import / Export', icon: ArrowUpDown, permission: 'export:execute' },
      { href: '/audit', label: 'Audit Logs', icon: ShieldCheck, permission: 'audit:view' },
      { href: '/backup', label: 'Backup', icon: Database, permission: 'backup:manage' },
      { href: '/users', label: 'User Management', icon: UserCog, permission: 'user:manage' },
    ],
  },
];
