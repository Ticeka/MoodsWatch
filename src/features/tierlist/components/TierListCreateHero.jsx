import React from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { Link } from 'react-router-dom';

export function TierListCreateHero({
  minimumRequired,
  pick,
  selectedItemsCount,
}) {
  const hasEnoughItems = selectedItemsCount >= minimumRequired;
  const steps = [
    ['#tierlist-create-source', pick('เลือกแหล่งรายการ', 'Choose a source')],
    ['#tierlist-create-items', pick('เพิ่มรายการ', 'Add items')],
    ['#tierlist-create-details', pick('ตั้งค่าและสร้าง', 'Review and create')],
  ];

  return (
    <section className="container tierlist-create-hero">
      <div className="tierlist-create-hero-copy">
        <Link className="tierlist-create-back" to="/tierlist">
          <ArrowLeft size={16} aria-hidden="true" /> {pick('สำรวจเทียร์ลิสต์', 'Browse tier lists')}
        </Link>
        <h1>{pick('สร้างเทียร์ลิสต์', 'Create a tier list')}</h1>
      </div>
      <div className="tierlist-create-progress">
        <p>
          {hasEnoughItems && <Check size={16} aria-hidden="true" />}
          <strong>{pick(`${selectedItemsCount} รายการที่เลือก`, `${selectedItemsCount} selected`)}</strong>
          <span>{pick(`ขั้นต่ำ ${minimumRequired} รายการ`, `Minimum ${minimumRequired}`)}</span>
        </p>
        <progress
          value={Math.min(selectedItemsCount, minimumRequired)}
          max={minimumRequired}
          aria-label={pick('จำนวนรายการเทียบกับขั้นต่ำ', 'Progress toward the minimum number of items')}
        />
      </div>
      <nav className="tierlist-create-steps" aria-label={pick('ขั้นตอนสร้างเทียร์ลิสต์', 'Tier list creation steps')}>
        <ol>
          {steps.map(([href, title], index) => (
            <li key={href}><a href={href}><span aria-hidden="true">{index + 1}</span>{title}</a></li>
          ))}
        </ol>
      </nav>
    </section>
  );
}
