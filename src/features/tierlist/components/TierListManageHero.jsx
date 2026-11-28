import React from 'react';
import { TierListBrowseHeader } from './TierListBrowseHeader';

export function TierListManageHero({ myListStats, myTemplatesCount, pick, userId }) {
  const stats = myListStats && [
    { label: pick('อันดับของฉัน', 'Rankings'), value: myListStats.totalCount },
    { label: pick('เทมเพลตของฉัน', 'Templates'), value: myTemplatesCount },
    { label: pick('อันดับสาธารณะ', 'Public rankings'), value: myListStats.publicCount },
  ];

  return (
    <TierListBrowseHeader
      pick={pick}
      userId={userId}
      title={pick('เทียร์ลิสต์ของฉัน', 'My tier lists')}
      description={pick('จัดอันดับต่อ แก้ชื่อ หรือเลือกว่าจะให้ใครเห็นรายการของคุณ', 'Continue ranking, edit names, or manage who can see your lists.')}
    >
      {stats && (
        <dl className="tierlist-manage-summary-grid">
          {stats.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </TierListBrowseHeader>
  );
}
