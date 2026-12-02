import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export function readUrlPage(params, defaultPage = 1, paramName = 'page') {
  const value = params.get(paramName);
  const page = Number(value);
  return /^\d+$/.test(value ?? '') && Number.isSafeInteger(page) && page >= defaultPage
    ? page
    : defaultPage;
}

export function writeUrlPage(params, page, defaultPage = 1, paramName = 'page') {
  if (Number.isSafeInteger(page) && page > defaultPage) {
    params.set(paramName, String(page));
  } else {
    params.delete(paramName);
  }
}

export function useUrlParams() {
  const { pathname, search, hash, key, state } = useLocation();
  const navigate = useNavigate();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const updateParams = useCallback((update, { replace = false } = {}) => {
    const browserHistory = window.history.state;
    const usesBrowserHistory = Number.isInteger(browserHistory?.idx);
    if (usesBrowserHistory && window.location.pathname !== pathname) return false;

    // BrowserRouter updates the address before React commits the new location.
    const hasPendingNavigation = usesBrowserHistory && (browserHistory.key ?? 'default') !== key;
    const currentParams = hasPendingNavigation ? new URLSearchParams(window.location.search) : params;
    const currentState = hasPendingNavigation ? browserHistory.usr : state;
    const next = new URLSearchParams(currentParams);
    update(next);
    const nextSearch = next.toString();
    if (nextSearch === currentParams.toString()) return false;

    navigate({ pathname, search: nextSearch, hash }, {
      replace,
      state: replace ? currentState : { ...currentState, paginationFrom: key },
    });
    return true;
  }, [hash, key, navigate, params, pathname, state]);

  return [params, updateParams];
}

export function useUrlPage(defaultPage = 1, paramName = 'page') {
  const [params, updateParams] = useUrlParams();
  const page = readUrlPage(params, defaultPage, paramName);
  const setPage = useCallback((update, options) => updateParams((next) => {
    const current = readUrlPage(next, defaultPage, paramName);
    writeUrlPage(next, typeof update === 'function' ? update(current) : update, defaultPage, paramName);
  }, options), [defaultPage, paramName, updateParams]);

  return [page, setPage];
}
