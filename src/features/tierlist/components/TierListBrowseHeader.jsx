import React from 'react';
import { Layers, LayoutGrid, Music2, Plus } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';

export function TierListBrowseHeader({ pick, userId, title, description, children }) {
  const navItems = [
    { to: '/tierlist', label: pick('เทมเพลต', 'Templates'), icon: LayoutGrid },
    { to: '/tierlist/songs', label: pick('เพลงเปิด–ปิด', 'Opening & ending songs'), icon: Music2 },
    ...(userId ? [{ to: '/tierlist/me', label: pick('รายการของฉัน', 'My tier lists'), icon: Layers }] : []),
  ];

  return (
    <header className="container tierlist-hub-header">
      <div className="tierlist-hub-title-row">
        <div>
          <h1>{title || pick('เทียร์ลิสต์', 'Tier List')}</h1>
          {description && <p>{description}</p>}
        </div>
        <Link className="tierlist-hub-primary" to="/tierlist/create">
          <Plus size={18} aria-hidden="true" />
          {pick('สร้างเทียร์ลิสต์', 'Create tier list')}
        </Link>
      </div>
      <nav className="tierlist-hub-nav" aria-label={pick('หน้าเทียร์ลิสต์', 'Tier list pages')}>
        {navItems.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} end to={to}>
            <Icon size={16} aria-hidden="true" /> {label}
          </NavLink>
        ))}
      </nav>
      {children}
    </header>
  );
}
