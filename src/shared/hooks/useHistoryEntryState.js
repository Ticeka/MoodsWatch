import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const MAX_CACHED_ENTRIES = 50;
const entries = new Map();

function readEntryValue(key, name, initialValue, fallbackKey) {
  const entry = entries.get(key);
  if (entry?.has(name)) return entry.get(name);
  const fallbackEntry = entries.get(fallbackKey);
  if (fallbackEntry?.has(name)) return fallbackEntry.get(name);
  return typeof initialValue === 'function' ? initialValue() : initialValue;
}

export function useHistoryEntryState(name, initialValue) {
  const { key, state: locationState } = useLocation();
  const navigationType = useNavigationType();
  const lastCommittedKey = useRef(key);
  const [state, setState] = useState(() => ({
    key,
    name,
    value: readEntryValue(key, name, initialValue, locationState?.paginationFrom),
  }));
  const { value } = state;

  if (state.key !== key || state.name !== name) {
    // A new page in the same list starts with the current filters and view state.
    const followsCurrentEntry = navigationType === 'REPLACE'
      || (navigationType === 'PUSH' && locationState?.paginationFrom === state.key);
    const nextValue = followsCurrentEntry && state.name === name
      ? value
      : readEntryValue(key, name, initialValue, locationState?.paginationFrom);
    setState({ key, name, value: nextValue });
  }

  useLayoutEffect(() => {
    const previousKey = lastCommittedKey.current;
    if (navigationType === 'REPLACE' && previousKey !== key) {
      entries.delete(previousKey);
    }
    lastCommittedKey.current = key;

    const entry = entries.get(key) ?? new Map();
    entry.set(name, value);
    entries.delete(key);
    entries.set(key, entry);
    if (entries.size > MAX_CACHED_ENTRIES) {
      entries.delete(entries.keys().next().value);
    }
  }, [key, name, navigationType, value]);

  const setValue = useCallback((update) => {
    setState((current) => {
      if (current.key !== key || current.name !== name) return current;
      const nextValue = typeof update === 'function' ? update(current.value) : update;
      return Object.is(nextValue, current.value) ? current : { key, name, value: nextValue };
    });
  }, [key, name]);

  return [value, setValue];
}
