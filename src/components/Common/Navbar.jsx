import { useRef, useEffect, useState, createElement } from 'react'
import { NavLink, useLocation }  from 'react-router-dom'
import { motion }                from 'framer-motion'
import {
  LayoutDashboard, ArrowLeftRight, Scale,
  BarChart2, MessageCircle, Settings, LogOut, Sun, Moon, SprayCan, Menu, X,
} from 'lucide-react'
import { animate }               from 'animejs'
import { useApp }                from '../../context/AppContext'
import { useChat }               from '../../hooks/useChat'
import { getAvatarByKey }        from '../../assets/avatars'
import AppLogo                   from '../../assets/AppLogo'

const NAV_ITEMS = [
  { to: '/',              icon: LayoutDashboard, label: 'Dashboard'     },
  { to: '/transacciones', icon: ArrowLeftRight,  label: 'Transacciones' },
  { to: '/liquidacion',   icon: Scale,           label: 'Liquidación'   },
  { to: '/estadisticas',  icon: BarChart2,        label: 'Estadísticas'  },
  { to: '/limpieza',      icon: SprayCan,        label: 'Limpieza'      },
  { to: '/chat',          icon: MessageCircle,   label: 'Chat'          },
  { to: '/ajustes',       icon: Settings,        label: 'Ajustes'       },
]

/** Micro-bounce en el icono cuando la ruta se activa */
function useBounceOnActive(ref, isActive) {
  const prevActive = useRef(false)
  useEffect(() => {
    if (isActive && !prevActive.current && ref.current) {
      animate(ref.current, {
        scale:    [1, 1.4, 1],
        duration: 350,
        easing:   'easeOutBack',
      })
    }
    prevActive.current = isActive
  }, [isActive, ref])
}

function NavItem({ to, icon: Icon, label, unreadCount }) {
  const iconRef = useRef(null)
  const location = useLocation()
  const isActive = to === '/' ? location.pathname === '/' : location.pathname.startsWith(to)

  useBounceOnActive(iconRef, isActive)

  return (
    <>
      {/* Desktop */}
      <NavLink
        to={to}
        end={to === '/'}
        className={({ isActive: a }) =>
          `hidden md:flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all relative
           ${a
             ? 'text-blue-400'
             : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
           }`
        }
      >
        {({ isActive: a }) => (
          <>
            {a && (
              <motion.span
                layoutId="nav-bg-desktop"
                className="absolute inset-0 bg-blue-600/20 border border-blue-500/20 rounded-xl"
                style={{ zIndex: -1 }}
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              />
            )}
            <span ref={iconRef} className="shrink-0">
              <Icon size={20}/>
            </span>
            <span className="hidden lg:block text-sm font-medium">{label}</span>
            {label === 'Chat' && unreadCount > 0 && (
              <span className="absolute right-2 top-2 bg-red-500 text-white text-xs
                               rounded-full w-4 h-4 flex items-center justify-center leading-none">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </>
        )}
      </NavLink>
    </>
  )
}

function MobileNavItem({ to, icon: Icon, label, unreadCount, onNavigate }) {
  const iconRef  = useRef(null)
  const location = useLocation()
  const isActive = to === '/' ? location.pathname === '/' : location.pathname.startsWith(to)

  useBounceOnActive(iconRef, isActive)

  return (
    <NavLink
      to={to}
      end={to === '/'}
      aria-label={label}
      onClick={onNavigate}
      className={({ isActive: a }) =>
        `flex shrink-0 flex-col items-center gap-0.5 px-2.5 py-1.5 rounded-xl relative transition-colors
         ${a ? 'text-blue-400' : 'text-slate-500'}`
      }
    >
      {({ isActive: a }) => (
        <>
          {a && (
            <motion.span
              layoutId="nav-bg-mobile"
              className="absolute inset-0 bg-blue-600/15 rounded-xl"
              style={{ zIndex: -1 }}
              transition={{ type: 'spring', stiffness: 400, damping: 35 }}
            />
          )}
          <span ref={iconRef}><Icon size={21}/></span>
          <span className="text-[11px]">{to === '/' ? 'Inicio' : to === '/transacciones' ? 'Movimientos' : label}</span>
          {label === 'Chat' && unreadCount > 0 && (
            <span className="absolute top-1 right-1 bg-red-500 text-white text-xs
                             rounded-full w-4 h-4 flex items-center justify-center leading-none">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </>
      )}
    </NavLink>
  )
}

export default function Navbar() {
  const [moreOpen, setMoreOpen] = useState(false)
  const { userProfile, groupMembers, darkMode, toggleDarkMode, logout } = useApp()
  const { unreadCount } = useChat()

  const MyAvatar = userProfile ? getAvatarByKey(userProfile.avatar) : null

  return (
    <>
      {/* ── Sidebar desktop ─────────────────────────────────────────────── */}
      <aside className="hidden md:flex flex-col w-20 lg:w-56 h-screen
                        bg-slate-900/95 border-r border-slate-800/60
                        fixed left-0 top-0 z-40 py-6 gap-1">

        {/* Logo */}
        <div className="px-4 mb-4 flex items-center gap-2">
          <div className="shrink-0">
            <AppLogo size={32}/>
          </div>
          <span className="hidden lg:block text-base font-bold text-white truncate">Cuentas</span>
        </div>

        {/* Perfil del usuario */}
        {userProfile && (
          <div className="px-3 mb-3">
            <div className="flex items-center gap-2 px-2 py-1.5 rounded-xl bg-slate-800/40">
              {MyAvatar && (
                <div className="shrink-0 w-8 h-8">
                  {createElement(MyAvatar, { state: 'normal', color: userProfile.color || '#2563eb', size: 32 })}
                </div>
              )}
              <div className="hidden lg:block min-w-0">
                <p className="text-sm text-white font-medium truncate">{userProfile.name}</p>
                <p className="text-xs text-slate-500 truncate">{userProfile.email}</p>
              </div>
            </div>
          </div>
        )}

        {/* Miembros del grupo */}
        {groupMembers.length > 1 && (
          <div className="px-3 mb-3">
            <p className="hidden lg:block text-xs text-slate-600 px-1 mb-1.5 uppercase tracking-wider">
              Grupo
            </p>
            <div className="flex flex-col gap-1">
              {groupMembers
                .filter(m => m.id !== userProfile?.id)
                .map(member => {
                  const Av = getAvatarByKey(member.avatar)
                  return (
                    <div key={member.id} className="flex items-center gap-2 px-2 py-1 rounded-lg">
                      <div className="shrink-0 w-6 h-6">
                        <Av state="normal" color={member.color || '#10b981'} size={24}/>
                      </div>
                      <span className="hidden lg:block text-xs text-slate-400 truncate">
                        {member.name}
                      </span>
                    </div>
                  )
                })}
            </div>
          </div>
        )}

        <div className="mx-4 border-t border-slate-800/60 mb-1"/>

        {/* Navegación desktop */}
        <nav className="flex flex-col gap-0.5 px-2 flex-1">
          {NAV_ITEMS.map(({ to, icon, label }) => (
            <NavItem key={to} to={to} icon={icon} label={label} unreadCount={unreadCount}/>
          ))}
        </nav>

        {/* Acciones inferiores */}
        <div className="px-2 flex flex-col gap-0.5">
          <button
            onClick={toggleDarkMode}
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl
                       text-slate-400 hover:text-white hover:bg-slate-800/60 transition-all"
          >
            {darkMode ? <Sun size={20}/> : <Moon size={20}/>}
            <span className="hidden lg:block text-sm">
              {darkMode ? 'Modo Claro' : 'Modo Oscuro'}
            </span>
          </button>
          <button
            onClick={logout}
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl
                       text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-all"
          >
            <LogOut size={20}/>
            <span className="hidden lg:block text-sm">Salir</span>
          </button>
        </div>
      </aside>

      {/* ── Navbar móvil inferior ────────────────────────────────────────── */}
      {/* overflow-x-auto: en pantallas estrechas los 7 items no caben todos a la
          vez (ej. "Ajustes" quedaba fuera de la vista sin forma de llegar a él);
          ahora, si no caben, se puede deslizar horizontalmente en vez de ocultarse. */}
      {moreOpen && <div className="md:hidden fixed inset-0 z-40 bg-slate-950/60" onClick={() => setMoreOpen(false)}>
        <nav aria-label="Más secciones" className="absolute bottom-20 left-3 right-3 rounded-2xl bg-slate-900 border border-slate-700 p-3" onClick={event => event.stopPropagation()}>
          <div className="flex items-center justify-between mb-2"><p className="font-semibold text-white">Más secciones</p><button type="button" aria-label="Cerrar menú" onClick={() => setMoreOpen(false)} className="p-2 text-slate-300"><X size={20}/></button></div>
          {NAV_ITEMS.filter(item => ['/liquidacion', '/estadisticas', '/ajustes'].includes(item.to)).map(({to, icon: Icon, label}) => <NavLink key={to} to={to} onClick={() => setMoreOpen(false)} className="flex items-center gap-3 p-3 text-slate-200 rounded-xl hover:bg-slate-800"><Icon size={20}/>{label}</NavLink>)}
        </nav>
      </div>}
      <nav aria-label="Navegación principal" className="md:hidden fixed bottom-0 left-0 right-0 z-40 mobile-nav
                      bg-slate-900/95 border-t border-slate-800/60
                      grid grid-cols-5 gap-0.5 py-1.5 px-1">
        {NAV_ITEMS.filter(item => ['/', '/transacciones', '/limpieza', '/chat'].includes(item.to)).map(({ to, icon, label }) => (
          <MobileNavItem key={to} to={to} icon={icon} label={label} unreadCount={unreadCount} onNavigate={() => setMoreOpen(false)}/>
        ))}
        <button type="button" aria-expanded={moreOpen} aria-label="Más secciones" onClick={() => setMoreOpen(value => !value)} className="flex flex-col items-center justify-center gap-0.5 text-slate-300 rounded-xl"><Menu size={21}/><span className="text-[11px]">Más</span></button>
      </nav>
    </>
  )
}
