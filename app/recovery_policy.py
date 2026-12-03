def keep_daily(days):
    dates=sorted(set(days),reverse=True)
    keep=set(dates[:7])
    weeks=set()
    for day in dates[7:]:
        week=day.isocalendar()[:2]
        if week not in weeks:
            keep.add(day)
            weeks.add(week)
            if len(weeks)==4:break
    return keep
