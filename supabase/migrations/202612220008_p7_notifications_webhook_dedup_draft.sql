-- Tadber (tadber) - P7 webhook smoke duplicate cleanup (DRAFT / MANUAL RUN)
-- Removes only the duplicated smoke-test webhook rows created before the
-- expression unique index was added; keeps the earliest row.
-- No other rows or tables are touched.

begin;

delete from public.notifications_webhook_inbox
 where tenant_id = '8f46df28-92b0-421a-a034-7bef01ab87f1'
   and provider_id is null
   and provider_message_id = 'wamid.smoke.p7.001'
   and id <> (
     select id
       from public.notifications_webhook_inbox
      where tenant_id = '8f46df28-92b0-421a-a034-7bef01ab87f1'
        and provider_id is null
        and provider_message_id = 'wamid.smoke.p7.001'
      order by created_at asc, id asc
      limit 1
   );

commit;
