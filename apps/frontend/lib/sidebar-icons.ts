import {
  Building2,
  Calendar,
  CalendarCheck,
  CalendarRange,
  ClipboardList,
  CreditCard,
  DoorOpen,
  GraduationCap,
  IdCard,
  Layers,
  LayoutDashboard,
  MessageSquare,
  Package,
  Settings,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { SidebarIconKey } from '@/lib/rbac';

const SIDEBAR_ICON_MAP = new Map<SidebarIconKey, LucideIcon>([
  ['dashboard', LayoutDashboard],
  ['reports', TrendingUp],
  ['admissions', UserPlus],
  ['students', GraduationCap],
  ['attendance', CalendarCheck],
  ['exams', ClipboardList],
  ['batches', Layers],
  ['sessions', CalendarRange],
  ['fees', CreditCard],
  ['payroll', UserCheck],
  ['timetable', Calendar],
  ['rooms', DoorOpen],
  ['inventory', Package],
  ['id-cards', IdCard],
  ['branches', Building2],
  ['staff', Users],
  ['employees', IdCard],
  ['hr', UserCheck],
  ['maintenance', Wrench],
  ['whatsapp', MessageSquare],
  ['settings', Settings],
]);

export function getSidebarIcon(key: SidebarIconKey): LucideIcon {
  return SIDEBAR_ICON_MAP.get(key) ?? LayoutDashboard;
}
