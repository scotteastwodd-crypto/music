'use strict';
// В приложении для Android подставляет тот же «мост», что есть в программе для Windows,
// чтобы вход, аккаунты и синхронизация работали одним и тем же кодом.
if (window.Capacitor?.isNativePlatform?.()) {
  const call = (method, data = {}) => window.Capacitor.nativePromise('GoogleDrive', method, data);
  window.desktop = {
    accounts: async () => (await call('accounts')).accounts,
    addAccount: () => call('addAccount'),
    googleToken: (email, quiet) => call('token', { email, quiet: !!quiet }),
    forget: (email) => call('forget', { email }),
  };
  document.documentElement.classList.add('android');
}
