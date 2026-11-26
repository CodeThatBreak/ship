import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { APP_ROUTES } from '@/constants/routes';
import { FLOW_HEADER_TEXT } from '../constants/flowHeader';

export default function FlowHeaderNavigation() {
  return (
    <nav aria-label={FLOW_HEADER_TEXT.FLOW_NAVIGATION} className="row-span-2 row-start-1 flex shrink-0 items-center">
      <Button
        variant="ghost"
        size="icon"
        aria-label={FLOW_HEADER_TEXT.BACK_TO_TASKS}
        title={FLOW_HEADER_TEXT.BACK_TO_TASKS}
        render={<Link href={APP_ROUTES.TASKS} />}
        className="text-muted-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
      </Button>
    </nav>
  );
}
