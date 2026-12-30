// Chromium's USB/HID backends open AppleUSBHostDeviceUserClient on macOS attach,
// racing AppleUSBAudioDevice on EP0 and wedging XMOS USB DACs (e.g. Grace m900).
export const CHROME_LAUNCH_ARGS = [
  '--disable-features=WebUSB,WebHID,UsbDeviceDetection',
  // Linux CI/containers without unprivileged user namespaces: opt in with VTT_NO_SANDBOX=1.
  ...(process.env.VTT_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
];
