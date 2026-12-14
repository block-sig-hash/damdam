-- From the damdam-site-stats D1 console. UTC days, no individual visitor records.
SELECT day, locale,
       SUM(CASE WHEN event='view' THEN total ELSE 0 END) AS page_views,
       SUM(CASE WHEN event='access' THEN total ELSE 0 END) AS early_access_clicks,
       SUM(CASE WHEN event='pilot' THEN total ELSE 0 END) AS team_pilot_clicks,
       SUM(CASE WHEN event='contact' THEN total ELSE 0 END) AS contact_clicks
FROM site_counts
WHERE day >= date('now', '-89 days')
GROUP BY day, locale
ORDER BY day DESC, locale;

SELECT day, locale, source, medium, campaign, total AS campaign_views
FROM campaign_counts WHERE day >= date('now','-89 days')
ORDER BY day DESC, total DESC;
