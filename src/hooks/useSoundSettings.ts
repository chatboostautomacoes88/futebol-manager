import { useEffect, useState } from 'react';
import { SoundSettings, soundEngine } from '../engine/soundEffects';

export function useSoundSettings() {
  const [settings, setSettings] = useState<SoundSettings>(() => soundEngine.getSettings());

  useEffect(() => {
    return soundEngine.subscribe(setSettings);
  }, []);

  return {
    muted: settings.muted,
    volume: settings.volume,
    toggleMute: () => soundEngine.toggleMute(),
    setMuted: (muted: boolean) => soundEngine.setMuted(muted),
    setVolume: (volume: number) => soundEngine.setVolume(volume),
  };
}
