import type { ReactElement } from 'react'

// Simple 24px line icons, drawn with currentColor so the tab bar can tint them.
const svg = (children: ReactElement) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" aria-hidden="true">
    {children}
  </svg>
)

export const DashboardIcon = () =>
  svg(
    <>
      <rect x="3.5" y="3.5" width="7" height="7" />
      <rect x="13.5" y="3.5" width="7" height="7" />
      <rect x="3.5" y="13.5" width="7" height="7" />
      <rect x="13.5" y="13.5" width="7" height="7" />
    </>,
  )

export const WorkoutsIcon = () => svg(<path d="M6.5 6v12M17.5 6v12M3 9v6M21 9v6M6.5 12h11" />)

export const CoachIcon = () => svg(<path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12z" />)

export const GoalIcon = () =>
  svg(
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="0.8" fill="currentColor" />
    </>,
  )
