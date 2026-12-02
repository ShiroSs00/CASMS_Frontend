import { Anchor, ArrowLeft, ArrowRight, BedDouble, Bell, BookOpen, Building2, Bus, CalendarCheck, CalendarDays, CalendarRange, Check, CheckCheck, ChevronDown, ChevronRight, ChevronUp, CircleAlert, CircleCheck, ClipboardCheck, ClipboardList, Clock, ConciergeBell, ContactRound, Eye, EyeOff, Gift, Globe, History, Info, Layers, LogOut, MapPin, Menu, Package, PanelLeftClose, PanelLeftOpen, Plus, Radar, ReceiptText, Route, ScanLine, Search, ShieldCheck, Ship, Ticket, Trash2, TriangleAlert, UserRoundCheck, Users, Wallet, X, type LucideProps } from 'lucide-react'

const icons = { anchor:Anchor, arrowLeft:ArrowLeft, arrowRight:ArrowRight, bedDouble:BedDouble, bell:Bell, bookOpen:BookOpen, building2:Building2, bus:Bus, calendarCheck:CalendarCheck, calendarDays:CalendarDays, calendarRange:CalendarRange, check:Check, checkCheck:CheckCheck, chevronDown:ChevronDown, chevronRight:ChevronRight, chevronUp:ChevronUp, circleAlert:CircleAlert, circleCheck:CircleCheck, clipboardCheck:ClipboardCheck, clipboardList:ClipboardList, clock:Clock, conciergeBell:ConciergeBell, contactRound:ContactRound, eye:Eye, eyeOff:EyeOff, gift:Gift, globe:Globe, history:History, info:Info, layers:Layers, logOut:LogOut, mapPin:MapPin, menu:Menu, package:Package, panelLeftClose:PanelLeftClose, panelLeftOpen:PanelLeftOpen, plus:Plus, radar:Radar, receiptText:ReceiptText, route:Route, scanLine:ScanLine, search:Search, shieldCheck:ShieldCheck, ship:Ship, ticket:Ticket, trash:Trash2, triangleAlert:TriangleAlert, userRoundCheck:UserRoundCheck, users:Users, wallet:Wallet, x:X }
export type IconName = keyof typeof icons

/** Decorative icon; the enclosing control supplies its accessible name. */
export function Icon({ name, size = 18, strokeWidth = 1.75, ...props }: Omit<LucideProps, 'ref'> & { name: IconName }) {
  const Component = icons[name]
  return <Component size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" {...props} />
}
