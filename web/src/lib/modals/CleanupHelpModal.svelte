<script lang="ts">
  import { Modal, ModalBody, Text } from '@immich/ui';
  import { mdiHelpCircleOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  type Section = 'start' | 'single' | 'group' | 'queue';

  type Props = {
    /** Section for the page the help was opened from; it is shown first. */
    focus?: Section;
    onClose: () => void;
  };

  let { focus = 'start', onClose }: Props = $props();

  // Full keys spelled out so the i18n types check every one.
  const sections = $derived({
    start: [
      [$t('cleanup_help_start_day'), $t('cleanup_help_start_day_detail')],
      [$t('cleanup_help_start_month'), $t('cleanup_help_start_month_detail')],
      [$t('cleanup_help_start_video'), $t('cleanup_help_start_video_detail')],
      [$t('cleanup_help_start_duplicate'), $t('cleanup_help_start_duplicate_detail')],
      [$t('cleanup_help_start_google'), $t('cleanup_help_start_google_detail')],
      [$t('cleanup_help_start_queue'), $t('cleanup_help_start_queue_detail')],
    ],
    single: [
      [$t('cleanup_help_single_delete'), $t('cleanup_help_single_delete_detail')],
      [$t('cleanup_help_single_keep'), $t('cleanup_help_single_keep_detail')],
      [$t('cleanup_help_single_skip'), $t('cleanup_help_single_skip_detail')],
      [$t('cleanup_help_single_undo'), $t('cleanup_help_single_undo_detail')],
      [$t('cleanup_help_single_zoom'), $t('cleanup_help_single_zoom_detail')],
    ],
    group: [
      [$t('cleanup_help_group_toggle'), $t('cleanup_help_group_toggle_detail')],
      [$t('cleanup_help_group_recommended'), $t('cleanup_help_group_recommended_detail')],
      [$t('cleanup_help_group_keep_selected'), $t('cleanup_help_group_keep_selected_detail')],
      [$t('cleanup_help_group_delete_all'), $t('cleanup_help_group_delete_all_detail')],
      [$t('cleanup_help_group_keep_all'), $t('cleanup_help_group_keep_all_detail')],
      [$t('cleanup_help_group_quick'), $t('cleanup_help_group_quick_detail')],
      [$t('cleanup_help_group_one_by_one'), $t('cleanup_help_group_one_by_one_detail')],
    ],
    queue: [
      [$t('cleanup_help_queue_waiting'), $t('cleanup_help_queue_waiting_detail')],
      [$t('cleanup_help_queue_delete_now'), $t('cleanup_help_queue_delete_now_detail')],
      [$t('cleanup_help_queue_cancel'), $t('cleanup_help_queue_cancel_detail')],
      [$t('cleanup_help_queue_dry_run'), $t('cleanup_help_queue_dry_run_detail')],
      [$t('cleanup_help_queue_retry'), $t('cleanup_help_queue_retry_detail')],
    ],
  });

  const order = $derived([
    focus,
    ...(['start', 'single', 'group', 'queue'] as Section[]).filter((key) => key !== focus),
  ]);
</script>

<Modal title={$t('cleanup_help_title')} icon={mdiHelpCircleOutline} {onClose} size="medium">
  <ModalBody>
    <div class="flex flex-col gap-6" data-testid="cleanup-help">
      {#each order as section (section)}
        <section class="flex flex-col gap-2" data-testid="cleanup-help-{section}">
          <Text fontWeight="semi-bold" color="primary">{$t(`cleanup_help_${section}`)}</Text>
          <dl class="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
            {#each sections[section] as [term, detail] (term)}
              <dt class="text-sm font-medium">{term}</dt>
              <dd class="text-sm text-gray-600 dark:text-gray-300">{detail}</dd>
            {/each}
          </dl>
        </section>
      {/each}
    </div>
  </ModalBody>
</Modal>
