/* APEX-REDESIGN-00C (Etapa C) — barrel do Design System
 *
 * Ponto único de import dos componentes apresentacionais do DS:
 *  - C2: fundações (page header, navegação, controles, formulário).
 *  - C3: cards, indicadores, tabela.
 *  - C4: feedback (alert/toast/skeleton/spinner), estados (loading/empty/
 *    error/recoverable), modais (ConfirmationDialog, DsModal, DsDrawer).
 * Nunca exporta lógica de negócio; DsToast é helper tipado do sonner.
 */
export { PageHeader, type PageHeaderProps } from './PageHeader'
export { SectionHeader, type SectionHeaderProps } from './SectionHeader'
export { Breadcrumb, type BreadcrumbItem, type BreadcrumbProps } from './Breadcrumb'
export { NavigationTabs, type NavigationTabItem, type NavigationTabsProps } from './NavigationTabs'
export { ResponsiveContainer, type ResponsiveContainerProps } from './ResponsiveContainer'
export {
  ContextSidebar,
  type ContextSidebarItem,
  type ContextSidebarSection,
  type ContextSidebarProps,
} from './ContextSidebar'
export { DsButton, DsIconButton, type DsButtonProps, type DsIconButtonProps } from './DsButton'
export { SearchInput, type SearchInputProps } from './SearchInput'
export { FilterBar, type FilterBarProps, type FilterChip } from './FilterBar'
export { DsFormField, type DsFormFieldProps } from './DsFormField'
export {
  DsCard,
  DsCardHeader,
  DsCardBody,
  DsCardFooter,
  type DsCardProps,
  type DsCardHeaderProps,
} from './DsCard'
export { MetricCard, StatCard, type MetricCardProps, type StatCardProps } from './MetricCard'
export {
  DsProgressBar,
  AttributeBar,
  type DsProgressBarProps,
  type AttributeBarProps,
  type BarTone,
} from './AttributeBar'
export { StatusBadge, type StatusBadgeProps, type StatusBadgeStatus } from './StatusBadge'
export { DsTooltip, DsTooltipProvider, DsTooltipTrigger, type DsTooltipProps } from './DsTooltip'
export { DsDataTable, type DsDataColumn, type DsDataTableProps, type DsAlign } from './DsDataTable'
export { DsAlert, type DsAlertProps, type DsAlertVariant } from './DsAlert'
export { DsToast, type DsToastTone } from './DsToast'
export { DsSkeletonText, DsSkeletonMetric, DsSkeletonTableRows, DsSpinner } from './DsSkeleton'
export {
  LoadingState,
  type LoadingStateProps,
  type LoadingVariant,
  type SkeletonPreset,
} from './LoadingState'
export { EmptyState, type EmptyStateProps } from './EmptyState'
export { ErrorState, type ErrorStateProps } from './ErrorState'
export { RecoverableState, type RecoverableStateProps } from './RecoverableState'
export {
  ConfirmationDialog,
  type ConfirmationDialogProps,
  type ConfirmationTone,
} from './ConfirmationDialog'
export {
  DsModal,
  DsModalTrigger,
  DsModalClose,
  type DsModalProps,
  type DsModalSize,
} from './DsModal'
export {
  DsDrawer,
  DsDrawerTrigger,
  DsDrawerClose,
  type DsDrawerProps,
  type DsDrawerSide,
} from './DsDrawer'
