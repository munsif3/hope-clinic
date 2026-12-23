import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import {
    CalendarDays,
    ClipboardList,
    LayoutDashboard,
    LogOut,
    Menu,
    Package,
    Stethoscope,
    Users,
    X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { auth } from '../config/firebase';
import OfflineIndicator from './OfflineIndicator';
import { clearVisitDrafts } from '../utils/visitDrafts';

const navigationGroups = [
    {
        label: 'Daily care',
        items: [
            { path: '/today', label: 'Today', icon: CalendarDays },
            { path: '/patients', label: 'Patients', icon: Users },
            { path: '/followups', label: 'Follow-ups', icon: ClipboardList },
        ],
    },
    {
        label: 'Clinic records',
        items: [
            { path: '/visits', label: 'Consultations', icon: Stethoscope },
            { path: '/inventory', label: 'Medicines', icon: Package },
            { path: '/', label: 'Overview', icon: LayoutDashboard },
        ],
    },
];

const mobileItems = navigationGroups[0].items;

function NavigationLink({ item, onClick, compact = false }) {
    return <NavLink
        to={item.path}
        end={item.path === '/'}
        onClick={onClick}
        className={({ isActive }) => compact
            ? `mobile-primary-link ${isActive ? 'is-active' : ''}`
            : `sidebar-link ${isActive ? 'is-active' : ''}`}
    >
        <item.icon size={compact ? 17 : 19} aria-hidden="true" />
        <span>{item.label}</span>
    </NavLink>;
}

export default function Layout() {
    const { userRole, userName } = useAuth();
    const navigate = useNavigate();
    const [sidebarOpen, setSidebarOpen] = useState(false);

    const handleLogout = async () => {
        try {
            await signOut(auth);
            try { clearVisitDrafts(window.sessionStorage); } catch { /* Account-scoped drafts remain inaccessible in the UI. */ }
            navigate('/login');
        } catch (error) {
            console.error('Failed to log out', error);
        }
    };

    return <div className="app-shell">
        <OfflineIndicator />

        <header className="mobile-header clinic-navigation md:hidden">
            <div className="brand-lockup">
                <img src="/logo.png" alt="" className="brand-mark" />
                <div><strong>Hope Clinic</strong><span>Clinical workspace</span></div>
            </div>
            <button
                type="button"
                aria-label={sidebarOpen ? 'Close navigation' : 'Open navigation'}
                aria-expanded={sidebarOpen}
                onClick={() => setSidebarOpen(value => !value)}
                className="icon-button"
            >
                {sidebarOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
        </header>

        <nav className="mobile-primary-nav clinic-navigation md:hidden" aria-label="Primary navigation">
            {mobileItems.map(item => <NavigationLink key={item.path} item={item} compact />)}
        </nav>

        {sidebarOpen && <button
            type="button"
            className="navigation-scrim md:hidden"
            aria-label="Close navigation"
            onClick={() => setSidebarOpen(false)}
        />}

        <aside className={`sidebar clinic-navigation ${sidebarOpen ? 'is-open' : ''}`}>
            <div className="sidebar-brand">
                <div className="brand-lockup">
                    <img src="/logo.png" alt="" className="brand-mark" />
                    <div><strong>Hope Clinic</strong><span>Clinical workspace</span></div>
                </div>
                <button type="button" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} className="icon-button md:hidden"><X size={20} /></button>
            </div>

            <nav className="sidebar-nav" aria-label="Clinic navigation">
                {navigationGroups.map(group => <div className="sidebar-group" key={group.label}>
                    <p>{group.label}</p>
                    {group.items.map(item => <NavigationLink key={item.path} item={item} onClick={() => setSidebarOpen(false)} />)}
                </div>)}
            </nav>

            <div className="sidebar-account">
                <div className="account-copy">
                    <span className="account-avatar" aria-hidden="true">{(userName || 'C').trim().charAt(0).toUpperCase()}</span>
                    <div><strong title={userName || 'Clinic account'}>{userName || 'Clinic account'}</strong><span>{userRole === 'doctor' ? 'Doctor' : userRole === 'assistant' ? 'Assistant' : 'Clinic account'}</span></div>
                </div>
                <button type="button" onClick={handleLogout} className="sidebar-signout"><LogOut size={18} />Sign Out</button>
            </div>
        </aside>

        <main className="app-main clinic-main">
            <div className="page-frame"><Outlet /></div>
        </main>
    </div>;
}
