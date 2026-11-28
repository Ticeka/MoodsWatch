import React from 'react';

export function TierListBrowseTabs({
  activeTabValue,
  label,
  onSelectTab,
  tabItems,
}) {
  return (
    <div className="tierlist-browse-tabs" role="group" aria-label={label}>
      {tabItems.map((tab) => {
        const isActive = activeTabValue === tab.value;

        return (
          <button
            key={tab.value}
            type="button"
            className={`tierlist-browse-tab${isActive ? ' is-active' : ''}`}
            aria-pressed={isActive}
            onClick={() => onSelectTab(tab.value)}
          >
            {tab.icon}{tab.label}
          </button>
        );
      })}
    </div>
  );
}
