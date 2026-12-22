import { useState } from 'react';
import { clearLog } from '@/src/core/applications';
import { resetProfiles } from '@/src/profile/store';
import { Section } from '@/src/ui/components/Section';
import { useI18n } from '@/src/ui/I18nProvider';
import type { MessageKey } from '@/src/ui/i18n';
import { isProfileExport, migrate, type Profile } from '@/src/profile/schema';
import { saveFile } from '@/src/ui/save-file';

const EXPORT_FILE_NAME = 'localapply-profile.json';

export function BackupSection({
  number,
  profile,
  update,
}: {
  number: number;
  profile: Profile;
  update: (patch: Partial<Profile>) => void;
}) {
  const { t } = useI18n();
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const exportJson = () => {
    saveFile(EXPORT_FILE_NAME, JSON.stringify(profile, null, 2), 'application/json');
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const data: unknown = JSON.parse(await file.text());
      // Any other JSON would come out as an empty profile and wipe this one.
      if (!isProfileExport(data)) return setNotice('backup.importFailed');
      update(migrate(data));
      setNotice('backup.imported');
    } catch {
      setNotice('backup.importFailed');
    }
  };

  return (
    <Section id="data" number={number} title={t('section.backup')} note={t('section.backup.note')}>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-quiet" onClick={exportJson}>
          {t('backup.export')}
        </button>
        <label className="btn-quiet">
          {t('backup.import')}
          <input
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={(e) => {
              void importJson(e.target.files?.[0]);
              // Lets the same file be chosen again.
              e.target.value = '';
            }}
          />
        </label>
        <button
          className="cursor-pointer text-sm font-medium text-danger underline-offset-3 hover:underline"
          onClick={() => {
            if (!confirm(t('backup.confirmDelete'))) return;
            void resetProfiles();
            void clearLog();
          }}
        >
          {t('backup.deleteAll')}
        </button>
        {notice && (
          <span role="status" className="text-sm text-ink-soft">
            {t(notice)}
          </span>
        )}
      </div>
    </Section>
  );
}
