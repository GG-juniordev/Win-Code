// What to do to set up the Android Emulator, for the first thing missing: the SDK, the emulator, a virtual device or
// hardware acceleration. Kept apart from the IDE's state, so the steps can be checked on their own.
import { useState } from 'react';
import { Copy } from 'lucide-react';
import type { AndroidSdkStatus } from '@shared/emulator';

export const STUDIO = 'https://developer.android.com/studio';

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="emulator-command">
      <code className="select-text">{text}</code>
      <button type="button" className="tool" aria-label="Copy command" title={copied ? 'Copied' : 'Copy'} onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}><Copy size={12} /></button>
    </div>
  );
}

/** What to do, step by step, for the first thing missing. */
export function setupSteps(status: AndroidSdkStatus): { title: string; intro: string; steps: React.ReactNode[] } {
  const tools = status.sdk ? `${status.sdk}\\cmdline-tools\\latest\\bin` : '';
  switch (status.problem) {
    case 'no-sdk': return {
      title: 'Install the Android SDK',
      intro: 'Exact mode runs the Android phone on the Android Emulator, which comes with Android Studio. WinCode looked in ANDROID_HOME, ANDROID_SDK_ROOT and %LOCALAPPDATA%\\Android\\Sdk.',
      steps: [
        <>Install Android Studio from <a href={STUDIO} target="_blank" rel="noreferrer">developer.android.com/studio</a>, or with winget:<Command text="winget install Google.AndroidStudio" /></>,
        'Open Android Studio once. Its setup wizard installs the SDK, the emulator and a system image.',
        'In Android Studio, choose Device Manager, then Create Virtual Device. Pixel 9 with the newest system image is a good start.',
        'Come back and choose Check Again.',
      ],
    };
    case 'no-emulator': return {
      title: 'Install the Android Emulator',
      intro: `The Android SDK in ${status.sdk} doesn’t have the emulator yet.`,
      steps: [
        'In Android Studio, open Settings › Languages & Frameworks › Android SDK › SDK Tools, tick Android Emulator and choose Apply. Or, with the command-line tools:',
        <Command key="c" text={`"${tools}\\sdkmanager.bat" emulator`} />,
        'Then create a virtual device in Android Studio’s Device Manager, and choose Check Again.',
      ],
    };
    case 'no-avd': {
      const image = status.images[0];
      return {
        title: 'Create a virtual device',
        intro: `The Android Emulator is installed, but there are no virtual devices in ${status.avdHome}.`,
        steps: [
          'In Android Studio, choose Device Manager, then Create Virtual Device, and pick a phone such as Pixel 9.',
          image
            ? <>Or create one with the system image you have:<Command text={`"${tools}\\avdmanager.bat" create avd -n Pixel_9 -k "${image}" -d pixel_9`} /></>
            : <>Or download a system image and create one with the command-line tools:<Command text={`"${tools}\\sdkmanager.bat" "system-images;android-35;google_apis;x86_64"`} /><Command text={`"${tools}\\avdmanager.bat" create avd -n Pixel_9 -k "system-images;android-35;google_apis;x86_64" -d pixel_9`} /></>,
          'Then choose Check Again.',
        ],
      };
    }
    case 'no-acceleration': return {
      title: 'Turn on hardware acceleration',
      intro: `The Android Emulator needs the processor’s virtualization to run. ${status.acceleration?.detail ?? ''}`,
      steps: [
        'Turn on virtualization (Intel VT-x or AMD-V) in the PC’s firmware settings, if it is off.',
        <>Turn on Windows Hypervisor Platform in Windows Features, or in PowerShell as administrator:<Command text="Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform -All" /></>,
        'Restart the PC, then choose Check Again.',
      ],
    };
    default: return { title: 'The Android Emulator is ready', intro: 'Choose a virtual device for the Android phone in the device menu.', steps: [] };
  }
}

