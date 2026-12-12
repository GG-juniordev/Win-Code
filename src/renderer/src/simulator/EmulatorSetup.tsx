// How to set up the Android Emulator for exact mode, from what WinCode found missing: the SDK, the emulator, a virtual
// device or hardware acceleration. Shown in the canvas where the Android phone would be, and as a dialog.
import { useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { set, useStore } from '../store';
import { Modal } from '../ui';
import { refreshEmulators } from './emulators';
import { setupSteps, STUDIO } from './emulatorSteps';

/** The steps, with a button to look again once they are done. */
export function EmulatorSetup({ compact, onSimulated }: { compact?: boolean; onSimulated?: () => void }) {
  const status = useStore((s) => s.androidSdk);
  const [checking, setChecking] = useState(false);
  if (!status) return <p className="text-secondary">Looking for the Android SDK…</p>;
  const { title, intro, steps } = setupSteps(status);
  const check = () => { setChecking(true); void refreshEmulators().finally(() => setChecking(false)); };
  return (
    <div className={`emulator-setup ${compact ? 'compact' : ''}`} role="region" aria-label="Android Emulator setup">
      <b>{title}</b>
      <p className="text-secondary">{intro}</p>
      {steps.length > 0 && <ol>{steps.map((step, i) => <li key={i}>{step}</li>)}</ol>}
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className="button" disabled={checking} onClick={check}><RefreshCw size={11} className={checking ? 'spin' : ''} /> Check Again</button>
        {status.problem === 'no-sdk' && <button type="button" className="button" onClick={() => window.open(STUDIO)}><ExternalLink size={11} /> Get Android Studio</button>}
        {onSimulated && <button type="button" className="button" onClick={onSimulated}>Use Simulated Phone</button>}
      </div>
    </div>
  );
}

export function EmulatorSetupDialog() {
  return (
    <Modal title="Android Emulator" width={520} footer={<button type="button" className="button primary" onClick={() => set({ dialog: null })}>Done</button>}>
      <div className="p-4"><EmulatorSetup /></div>
    </Modal>
  );
}
