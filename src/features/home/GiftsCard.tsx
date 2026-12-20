// Home: "Give a gift 🎁" plus presents waiting to be unwrapped (src/features/money/Gifts.tsx has the full page).
import { LinkButton, cx } from '../../components/ui';
import { api } from '../../lib/api';
import { useFeatures } from '../../lib/features';
import { useApp, useLoad } from '../../lib/session';

/** Home: "Give a gift" plus presents waiting to be unwrapped. */
export function GiftsCard({ stamp, className }: { stamp: string; className?: string }) {
  const { me } = useApp();
  const features = useFeatures();
  const list = useLoad(() => api.listGifts(), [me?.id, stamp]);
  const waiting = list.data?.to_unwrap ?? 0;
  const on = features.on('spotted');
  if (!on && waiting === 0) return null;
  return (
    <div className={cx('space-y-2', className)}>
      {waiting > 0 && (
        <LinkButton to="/money/gifts#unwrap" size="lg" block className="h-auto min-h-14 whitespace-normal py-2 text-[17px]">
          <span aria-hidden="true" className="text-xl">🎁</span> {waiting === 1 ? 'A gift for you to unwrap!' : `${waiting} gifts for you to unwrap!`}
        </LinkButton>
      )}
      <div className="flex gap-2">
        {on && <LinkButton to="/money/gifts/new" variant="secondary" className="flex-1" icon="gift">Give a gift</LinkButton>}
        <LinkButton to="/money/gifts" variant="ghost" className="flex-1">My gifts</LinkButton>
      </div>
    </div>
  );
}
