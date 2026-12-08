/** @type {import('@capacitor/cli').CapacitorConfig} */
const config = {
  appId: 'com.seemymoney.app',
  appName: 'See My Money',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorSQLite: {
      androidIsEncryption: false,
    },
  },
}

export default config
