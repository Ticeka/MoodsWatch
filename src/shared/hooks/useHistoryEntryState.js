import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const MAX_CACHED_ENTRIES = 50;
const entries = new Map();

function readEntryValue(key, name, initialValue) {
  const entry = entries.get(key);
  if (entry?.has(name)) return entry.get(name);
  return typeof initialValue === 'function' ? initialValue() : initialValue;
}

export function useHistoryEntryState(name, initialValue) {
  const { key } = useLocation();
  const navigationType = useNavigationType();
  const lastCommittedKey = useRef(key);
  const [state, setState] = useState(() => ({
    key,
    name,
    value: readEntryValue(key, name, initialValue),
  }));
  const { value } = state;

  if (state.key !== key || state.name !== name) {
    // Query-string replacements still belong to the same browser history entry.
    const nextValue = navigationType === 'REPLACE' && state.name === name
      ? value
      : readEntryValue(key, name, initialValue);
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
