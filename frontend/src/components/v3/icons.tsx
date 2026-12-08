import type { SVGProps } from "react"

function Svg({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill="none" {...props}>
      {children}
    </svg>
  )
}

export function IconCopy(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" className="i-copy" {...props}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.75" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10.5 3.5v-.25A1.75 1.75 0 0 0 8.75 1.5h-5A1.75 1.75 0 0 0 2 3.25v5c0 .97.78 1.75 1.75 1.75H4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

export function IconCheck(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" className="i-ok" {...props}>
      <path d="m3.5 8.5 3 3 6-7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconExt(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" {...props}>
      <path d="M6 3.5H4.25A1.75 1.75 0 0 0 2.5 5.25v6.5c0 .97.78 1.75 1.75 1.75h6.5c.97 0 1.75-.78 1.75-1.75V10M9 2.5h4.5V7M13.25 2.75 7.5 8.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconLock(props: SVGProps<SVGSVGElement>) {
  return (
    <Svg {...props}>
      <rect x="4" y="9" width="12" height="8" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  )
}

export function IconShield(props: SVGProps<SVGSVGElement>) {
  return (
    <Svg {...props}>
      <path d="M10 2.5 4 4.75v4.6c0 3.7 2.4 6.6 6 8.15 3.6-1.55 6-4.45 6-8.15v-4.6L10 2.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </Svg>
  )
}

export function IconGift(props: SVGProps<SVGSVGElement>) {
  return (
    <Svg {...props}>
      <rect x="3" y="7.5" width="14" height="9.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3 10.5h14M10 7.5V17M10 7.5c-1-3.5-4.5-3.5-4.5-1.5 0 1.2 1.6 1.5 4.5 1.5Zm0 0c1-3.5 4.5-3.5 4.5-1.5 0 1.2-1.6 1.5-4.5 1.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </Svg>
  )
}

export function IconUser(props: SVGProps<SVGSVGElement>) {
  return (
    <Svg {...props}>
      <circle cx="10" cy="7" r="3" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4 16.5c.6-3 3-4.5 6-4.5s5.4 1.5 6 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  )
}

export function IconInfo(props: SVGProps<SVGSVGElement>) {
  return (
    <Svg {...props}>
      <circle cx="10" cy="10" r="7.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 9v4.5M10 6.6v.01" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </Svg>
  )
}

export function IconArrow(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" className="arrow" {...props}>
      <path d="M4 10h12m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconChev(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" className="chev" {...props}>
      <path d="m5 8 5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconPlus(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill="none" className="plus" {...props}>
      <path d="M10 4.5v11M4.5 10h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

export function IconTree(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" {...props}>
      <circle cx="10" cy="4.5" r="2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="5" cy="15.5" r="2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="15" cy="15.5" r="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 6.5v3.5M10 10l-4 3.6M10 10l4 3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

export function IconFlag(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" {...props}>
      <path d="M5 17.5V3.5m0 0h9l-2 3.5 2 3.5H5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconPeople(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" {...props}>
      <circle cx="7" cy="7.5" r="2.5" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="14" cy="8.5" r="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M2.5 16c.5-2.6 2.3-4 4.5-4s4 1.4 4.5 4M12.5 12.3c2.1-.4 4.2.8 5 3.7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

export function IconQuote(props: SVGProps<SVGSVGElement>) {
  return (
    <Svg width="20" height="20" {...props}>
      <path d="M4 5.5h12M4 10h8M4 14.5h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  )
}

export function IconPen(props: SVGProps<SVGSVGElement>) {
  return (
    <Svg {...props}>
      <path d="m12.5 4.5 3 3L7 16H4v-3l8.5-8.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </Svg>
  )
}

export function IconWallet(props: SVGProps<SVGSVGElement>) {
  return (
    <Svg width="18" height="18" {...props}>
      <rect x="3" y="5" width="14" height="11" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3 8h14M13 12h1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  )
}

export function IconSliders(props: SVGProps<SVGSVGElement>) {
  return (
    <Svg width="18" height="18" {...props}>
      <path d="M3.5 6h6M13.5 6h3M3.5 14h3M10.5 14h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="11.5" cy="6" r="2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="8.5" cy="14" r="2" stroke="currentColor" strokeWidth="1.5" />
    </Svg>
  )
}
