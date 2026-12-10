'use client';
import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FIELD_MAPPING_COPY } from '@/components/settings/integrations/constants/fieldMapping';
import type { InstanceRow } from '../../../types';
import { FieldMappingModal } from './FieldMappingModal';

/** The instance card's "Field mapping" entry point: trigger button + the
 *  editor modal, mounted only while open so the draft resets each open. */
export const FieldMappingSection = ({
  kind,
  instance,
  isActiveInstance,
}: {
  kind: string;
  instance: InstanceRow;
  isActiveInstance: boolean;
}) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className="flex items-center justify-end">
        <Button size="xs" variant="outline" onClick={() => setOpen(true)}>
          <SlidersHorizontal size={12} /> {FIELD_MAPPING_COPY.TRIGGER}
        </Button>
      </div>
      {open && (
        <FieldMappingModal kind={kind} instance={instance} isActiveInstance={isActiveInstance} onClose={() => setOpen(false)} />
      )}
    </>
  );
};