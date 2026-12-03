'use client';

import React from 'react';
import type { Grn } from '@cold-storage/contracts';
import { Badge, SearchBar } from '@/components/ui';
import { useGlobalGrnSearch } from './useGlobalGrnSearch';
import styles from './GlobalGrnSearch.module.css';

export interface GlobalGrnSearchProps {
  onSelect?: (grn: Grn) => void;
}

export function GlobalGrnSearch({ onSelect }: GlobalGrnSearchProps = {}) {
  const {
    selectedFacilityId,
    query,
    setQuery,
    results,
    loading,
    isOpen,
    setIsOpen,
    selectedIndex,
    containerRef,
    handleSelect,
    handleSearchAction,
    handleKeyDown,
    clearSearch,
  } = useGlobalGrnSearch(onSelect);

  if (!selectedFacilityId) return null;

  return (
    <div ref={containerRef} className={styles.container}>
      <SearchBar
        id="global-grn-search-input"
        value={query}
        onChange={setQuery}
        onFocus={() => query.trim() && setIsOpen(true)}
        onKeyDown={handleKeyDown}
        onSearch={handleSearchAction}
        onClear={clearSearch}
        placeholder="Search GRN #, Customer, Commodity, Vehicle, Gate Pass..."
        ariaLabel="Global GRN Search"
        className={styles.searchBar}
      />

      {isOpen && (
        <div className={styles.dropdown} role="listbox" aria-label="GRN Search Results">
          <div className={styles.dropdownHeader}>GRN Records</div>
          {loading ? (
            <div className={styles.statusMessage}>Searching GRNs...</div>
          ) : results.length === 0 ? (
            <div className={styles.statusMessage}>No GRNs found matching &ldquo;{query}&rdquo;</div>
          ) : (
            <ul className={styles.resultList}>
              {results.map((grn, idx) => (
                <li
                  key={grn.id}
                  className={`${styles.resultItem} ${idx === selectedIndex ? styles.selected : ''}`}
                  onClick={() => handleSelect(grn)}
                  role="option"
                  aria-selected={idx === selectedIndex}
                >
                  <div className={styles.itemTop}>
                    <span className={styles.grnNum}>{grn.grnNumber}</span>
                    {grn.bondNumber && <Badge variant="warning">Bond: {grn.bondNumber}</Badge>}
                    <span className={styles.dateText}>
                      {new Date(grn.date).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                  <div className={styles.itemSub}>
                    <span className={styles.customer}>{grn.customerName}</span>
                    <span className={styles.details}>
                      • {grn.commodityName} • {grn.bags} Bags (Chamber {grn.chamber})
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
