begin;

-- Keep verified local signup blocks independent of upstream list churn.
insert into public.signup_email_domain_rules(domain,allowed) values
('5ivedom.com',false),
('abs.lat',false),
('britain.lat',false),
('celebgp.com',false),
('diycharm.com',false),
('gogoanim.com',false),
('seevio.org',false)
on conflict(domain) do nothing;

commit;
