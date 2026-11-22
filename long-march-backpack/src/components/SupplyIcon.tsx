import type { SupplyIconName } from '../types/game'

interface Props {
  name: SupplyIconName
  className?: string
}

/** 纯内联 SVG 物资图标，零外部素材 */
export default function SupplyIcon({ name, className = 'w-6 h-6' }: Props) {
  const common = {
    className,
    viewBox: '0 0 32 32',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }

  switch (name) {
    case 'ration':
      return (
        <svg {...common}>
          <path d="M5 17h22l-2.5 9h-17L5 17Z" />
          <path d="M8 14c1-3 4-4 6-2 2-3 6-3 8 0 2-2 4-1 4 2" />
          <path d="M11 21h10" />
        </svg>
      )
    case 'coat':
      return (
        <svg {...common}>
          <path d="M12 6l4 2 4-2 6 4-3 7-2-1v10H11V16l-2 1-3-7 6-4Z" />
          <path d="M16 8v18M12 6c0 3 1.5 4 4 4s4-1 4-4" />
        </svg>
      )
    case 'chili':
      return (
        <svg {...common}>
          <path d="M19 7c1-2 4-2 5 0-1 1-3 2-5 2" />
          <path d="M19 9c4 1 5 5 3 9-2 5-7 8-12 7 2-2 3-4 3-7 0-5 2-9 6-9Z" />
        </svg>
      )
    case 'rifle':
      return (
        <svg {...common}>
          <path d="M4 12h22l2 2h-4v3h-3v-3H14l-2 6h-3l1-6H4v-2Z" />
          <path d="M20 17l2 7h-3l-2-7M8 12V9h4v3" />
        </svg>
      )
    case 'shoes':
      return (
        <svg {...common}>
          <path d="M4 20c5-1 7-3 8-8l6 2c2 1 4 3 9 4 1 3-1 5-5 5H8c-3 0-5-1-4-3Z" />
          <path d="M11 16l3 3M15 17l3 3M19 18l3 3" />
        </svg>
      )
    case 'bandage':
      return (
        <svg {...common}>
          <rect x="4" y="11" width="24" height="10" rx="3" transform="rotate(-35 16 16)" />
          <path d="M14 12v8M10 16h8" />
        </svg>
      )
    case 'radio':
      return (
        <svg {...common}>
          <rect x="5" y="12" width="22" height="13" rx="2" />
          <path d="M9 16h9v5H9zM18 16h5M23 16v5M21 12L26 4M6 25v3M26 25v3" />
          <circle cx="10" cy="22" r="1" />
        </svg>
      )
    case 'clapper':
      return (
        <svg {...common}>
          <path d="M7 14l14-8 4 6-14 8-4-6ZM12 21l14-8 4 6-14 8-4-6Z" />
          <path d="M7 14l-2 4 4 3 3-3" />
        </svg>
      )
    case 'teapot':
      return (
        <svg {...common}>
          <path d="M8 14h13v7a4 4 0 0 1-4 4h-5a4 4 0 0 1-4-4v-7Z" />
          <path d="M21 16c4 0 5 6 1 7M11 14c-2-3 3-4 1-7M9 7h6" />
        </svg>
      )
    case 'map':
      return (
        <svg {...common}>
          <path d="M4 7l8-3 8 3 8-3v21l-8 3-8-3-8 3V7Z" />
          <path d="M12 4v21M4 7l8 3 8-3 8 3M20 10v21" />
        </svg>
      )
    case 'hook':
      return (
        <svg {...common}>
          <path d="M16 5v9a6 6 0 1 1-12 0" />
          <path d="M16 5a2 2 0 1 1 4 0 2 2 0 0 1-4 0ZM16 14l-4 4" />
        </svg>
      )
    case 'book':
      return (
        <svg {...common}>
          <path d="M6 5h18v22H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" />
          <path d="M10 5v22M13 11h8M13 16h8" />
        </svg>
      )
    case 'compass':
      return (
        <svg {...common}>
          <circle cx="16" cy="16" r="12" />
          <path d="M20 12l-3 7-7 3 3-7 7-3Z" />
          <circle cx="16" cy="16" r="1" />
        </svg>
      )
    case 'page':
      return (
        <svg {...common}>
          <path d="M7 4h13l5 5v19H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
          <path d="M20 4v5h5M10 14h12M10 19h12M10 24h8" />
        </svg>
      )
  }
}
