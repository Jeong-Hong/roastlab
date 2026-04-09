"""
생산 예측(Forecast) API
가중이동평균 기반 주간 생산 예측 + 예측 정확도 조회
"""
import math
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from database import get_db
from models import BlendRecipe, ForecastSnapshot, GreenBean, ProductionLog, RecipeItem, ShipmentDetail
from stock_calc import calc_closing_aware_stock

router = APIRouter()


@router.get("/forecast", summary="블렌딩별 주간 생산 예측")
def get_production_forecast(
    weeks: int = Query(4, ge=1, le=12, description="분석 주간 수"),
    db: Session = Depends(get_db),
):
    """
    최근 N주 생산 데이터를 기반으로 가중이동평균 예측.
    최근 주일수록 높은 가중치(1, 2, 3, ..., N).
    """
    today = date.today()
    days_since_monday = today.weekday()
    this_monday = today - timedelta(days=days_since_monday)
    period_end = this_monday - timedelta(days=1)
    period_start = this_monday - timedelta(weeks=weeks)

    logs = (
        db.query(ProductionLog)
        .options(
            joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
        )
        .filter(
            ProductionLog.production_date >= period_start,
            ProductionLog.production_date <= period_end,
        )
        .all()
    )

    recipe_weeks = {}
    recipe_info = {}

    for log in logs:
        rid = log.recipe_id
        recipe = log.recipe
        if not recipe:
            continue
        roaster = recipe.roaster
        output_per_batch = recipe.output_weight_kg or (roaster.output_weight_kg if roaster else 0)
        output_kg = log.batch_count * output_per_batch
        days_from_start = (log.production_date - period_start).days
        week_idx = days_from_start // 7
        if week_idx < 0 or week_idx >= weeks:
            continue
        if rid not in recipe_weeks:
            recipe_weeks[rid] = {}
            recipe_info[rid] = {
                "name": recipe.name,
                "roaster_name": roaster.name if roaster else "",
                "batch_output_kg": output_per_batch,
            }
        recipe_weeks[rid][week_idx] = recipe_weeks[rid].get(week_idx, 0) + output_kg

    forecasts = []
    for rid, week_data in recipe_weeks.items():
        info = recipe_info[rid]
        weekly_data = [round(week_data.get(i, 0), 1) for i in range(weeks)]
        total_weight = 0
        weighted_sum = 0
        for i, val in enumerate(weekly_data):
            w = i + 1
            weighted_sum += val * w
            total_weight += w
        weighted_avg = round(weighted_sum / total_weight, 1) if total_weight > 0 else 0
        mid = weeks // 2
        older_vals = weekly_data[:mid]
        recent_vals = weekly_data[mid:]
        older_avg = sum(older_vals) / len(older_vals) if older_vals else 0
        recent_avg = sum(recent_vals) / len(recent_vals) if recent_vals else 0
        if older_avg > 0:
            change_pct = (recent_avg - older_avg) / older_avg
        elif recent_avg > 0:
            change_pct = 1.0
        else:
            change_pct = 0.0
        if change_pct >= 0.1:
            trend = "up"
        elif change_pct <= -0.1:
            trend = "down"
        else:
            trend = "stable"
        batch_output = info["batch_output_kg"]
        forecasts.append({
            "recipe_id": rid,
            "recipe_name": info["name"],
            "roaster_name": info["roaster_name"],
            "weekly_data": weekly_data,
            "weighted_avg_kg": weighted_avg,
            "production_avg_kg": weighted_avg,
            "trend": trend,
            "trend_pct": round(change_pct * 100, 1),
            "recommended_kg": weighted_avg,
            "recommended_batches": math.ceil(weighted_avg / batch_output) if batch_output > 0 else 0,
            "batch_output_kg": batch_output,
        })

    # ── Shipment (demand) data for the same period ──
    shipment_logs = (
        db.query(ShipmentDetail)
        .filter(
            ShipmentDetail.shipment_date >= period_start,
            ShipmentDetail.shipment_date <= period_end,
        )
        .all()
    )

    shipment_weeks = {}  # {recipe_id: {week_idx: total_kg}}
    for s in shipment_logs:
        days_from_start = (s.shipment_date - period_start).days
        week_idx = days_from_start // 7
        if week_idx < 0 or week_idx >= weeks:
            continue
        if s.recipe_id not in shipment_weeks:
            shipment_weeks[s.recipe_id] = {}
        shipment_weeks[s.recipe_id][week_idx] = shipment_weeks[s.recipe_id].get(week_idx, 0) + s.quantity_kg

    has_shipment_data = len(shipment_logs) > 0

    # Enrich forecasts with shipment data
    for f in forecasts:
        rid = f["recipe_id"]
        sw = shipment_weeks.get(rid, {})
        shipment_weekly = [round(sw.get(i, 0), 1) for i in range(weeks)]
        # Weighted avg for shipment
        s_total_weight = 0
        s_weighted_sum = 0
        for i, val in enumerate(shipment_weekly):
            w = i + 1
            s_weighted_sum += val * w
            s_total_weight += w
        shipment_avg = round(s_weighted_sum / s_total_weight, 1) if s_total_weight > 0 else 0
        f["shipment_weekly"] = shipment_weekly
        f["shipment_avg_kg"] = shipment_avg

        # Use shipment (demand) as recommended production
        batch_output = f["batch_output_kg"]
        demand_batches = math.ceil(shipment_avg / batch_output) if batch_output > 0 and shipment_avg > 0 else 0
        demand_kg = round(demand_batches * batch_output, 1)
        f["demand_recommended_kg"] = demand_kg
        f["demand_recommended_batches"] = demand_batches
        # Override recommended_kg/batches with demand-based values
        if shipment_avg > 0:
            f["recommended_kg"] = demand_kg
            f["recommended_batches"] = demand_batches
        f["overproduction_kg"] = round(f["recommended_kg"] - demand_kg, 1)

    # Also add shipment-only recipes not in production
    for rid, sw in shipment_weeks.items():
        if rid in recipe_weeks:
            continue
        recipe = db.query(BlendRecipe).options(
            joinedload(BlendRecipe.roaster)
        ).filter(BlendRecipe.id == rid).first()
        if not recipe:
            continue
        roaster = recipe.roaster
        output_per_batch = recipe.output_weight_kg or (roaster.output_weight_kg if roaster else 0)
        shipment_weekly = [round(sw.get(i, 0), 1) for i in range(weeks)]
        s_total_weight = 0
        s_weighted_sum = 0
        for i, val in enumerate(shipment_weekly):
            w = i + 1
            s_weighted_sum += val * w
            s_total_weight += w
        shipment_avg = round(s_weighted_sum / s_total_weight, 1) if s_total_weight > 0 else 0
        demand_batches = math.ceil(shipment_avg / output_per_batch) if output_per_batch > 0 and shipment_avg > 0 else 0
        demand_kg = round(demand_batches * output_per_batch, 1)
        forecasts.append({
            "recipe_id": rid,
            "recipe_name": recipe.name,
            "roaster_name": roaster.name if roaster else "",
            "weekly_data": [0.0] * weeks,
            "weighted_avg_kg": 0,
            "production_avg_kg": 0,
            "trend": "stable",
            "trend_pct": 0,
            "recommended_kg": demand_kg,
            "recommended_batches": demand_batches,
            "batch_output_kg": output_per_batch,
            "shipment_weekly": shipment_weekly,
            "shipment_avg_kg": shipment_avg,
            "demand_recommended_kg": demand_kg,
            "demand_recommended_batches": demand_batches,
            "overproduction_kg": 0,
        })

    roaster_order = {"G60": 0, "P25": 1, "L12": 2, "Stronghold": 3}
    forecasts.sort(key=lambda f: (roaster_order.get(f["roaster_name"], 99), -f["recommended_kg"]))

    week_labels = []
    for i in range(weeks):
        w_start = period_start + timedelta(weeks=i)
        w_end = w_start + timedelta(days=6)
        week_labels.append(f"{w_start.month}/{w_start.day}~{w_end.month}/{w_end.day}")

    # ── Green bean requirement calculation ──
    bean_need_map = {}  # {bean_id: required_kg}
    for f in forecasts:
        demand_kg = f.get("demand_recommended_kg", 0)
        if demand_kg <= 0:
            continue
        recipe_items = db.query(RecipeItem).filter(
            RecipeItem.recipe_id == f["recipe_id"]
        ).all()
        for item in recipe_items:
            bid = item.green_bean_id
            need = round(demand_kg * item.ratio_pct / 100, 2)
            bean_need_map[bid] = bean_need_map.get(bid, 0) + need

    green_bean_requirements = []
    if bean_need_map:
        bean_ids = list(bean_need_map.keys())
        beans = db.query(GreenBean).filter(GreenBean.id.in_(bean_ids)).all()
        bean_info = {b.id: b for b in beans}

        for bid, required_kg in bean_need_map.items():
            bean = bean_info.get(bid)
            if not bean:
                continue

            current_stock = round(calc_closing_aware_stock(db, bid), 2)

            required_kg = round(required_kg, 1)
            diff_kg = round(current_stock - required_kg, 1)

            if diff_kg < 0:
                status = "danger"
            elif diff_kg < required_kg * 0.2:
                status = "warning"
            else:
                status = "safe"

            monthly_required = round(required_kg * 4, 1)
            monthly_diff = round(current_stock - monthly_required, 1)
            if monthly_diff < 0:
                monthly_status = "danger"
            elif monthly_diff < monthly_required * 0.2:
                monthly_status = "warning"
            else:
                monthly_status = "safe"

            green_bean_requirements.append({
                "bean_id": bid,
                "bean_name": bean.name,
                "required_kg": required_kg,
                "current_stock_kg": current_stock,
                "diff_kg": diff_kg,
                "status": status,
                "monthly_required_kg": monthly_required,
                "monthly_diff_kg": monthly_diff,
                "monthly_status": monthly_status,
            })

        # Sort: danger first, then warning, then safe
        status_order = {"danger": 0, "warning": 1, "safe": 2}
        green_bean_requirements.sort(
            key=lambda x: (status_order.get(x["status"], 9), -x["required_kg"])
        )

    # ── Auto-save forecast snapshot (once per target week) ──
    forecast_today = date.today()
    next_monday = forecast_today + timedelta(days=(7 - forecast_today.weekday()) % 7)
    if next_monday == forecast_today:
        next_monday = forecast_today + timedelta(days=7)

    existing = db.query(ForecastSnapshot).filter(
        ForecastSnapshot.forecast_week_start == next_monday
    ).first()
    if not existing:
        for f in forecasts:
            demand_kg = f.get("demand_recommended_kg", 0)
            if demand_kg > 0:
                db.add(ForecastSnapshot(
                    forecast_week_start=next_monday,
                    recipe_id=f["recipe_id"],
                    predicted_kg=demand_kg,
                ))
        try:
            db.commit()
        except Exception:
            db.rollback()

    return {
        "weeks_analyzed": weeks,
        "period_start": str(period_start),
        "period_end": str(period_end),
        "week_labels": week_labels,
        "forecasts": forecasts,
        "has_shipment_data": has_shipment_data,
        "green_bean_requirements": green_bean_requirements,
    }


@router.get("/forecast/accuracy", summary="예측 정확도 조회")
def get_forecast_accuracy(db: Session = Depends(get_db)):
    """과거 예측 스냅샷 vs 실제 출고량 비교"""
    today = date.today()
    this_monday = today - timedelta(days=today.weekday())

    # Get completed weeks (snapshots whose target week has already ended)
    snapshots = db.query(ForecastSnapshot).filter(
        ForecastSnapshot.forecast_week_start < this_monday
    ).order_by(ForecastSnapshot.forecast_week_start.desc()).all()

    if not snapshots:
        return {
            "has_data": False,
            "message": "예측 데이터 수집 중입니다. 최소 1주 후부터 정확도를 확인할 수 있습니다.",
            "weeks": [],
            "overall_accuracy": None,
        }

    # Group by week
    week_groups = {}
    for s in snapshots:
        key = str(s.forecast_week_start)
        if key not in week_groups:
            week_groups[key] = []
        week_groups[key].append(s)

    weeks_result = []
    total_error_sum = 0
    total_count = 0

    for week_start_str, snaps in sorted(week_groups.items(), reverse=True)[:8]:
        week_start = snaps[0].forecast_week_start
        week_end = week_start + timedelta(days=6)

        recipe_results = []
        week_error_sum = 0
        week_count = 0

        for snap in snaps:
            # Actual shipment for this recipe in this week
            actual = db.query(
                func.coalesce(func.sum(ShipmentDetail.quantity_kg), 0)
            ).filter(
                ShipmentDetail.recipe_id == snap.recipe_id,
                ShipmentDetail.shipment_date >= week_start,
                ShipmentDetail.shipment_date <= week_end,
            ).scalar()

            predicted = snap.predicted_kg
            actual = round(actual, 1)
            error_pct = round(abs(predicted - actual) / predicted * 100, 1) if predicted > 0 else 0
            accuracy = round(100 - error_pct, 1)

            recipe_name = snap.recipe.name if snap.recipe else "Unknown"
            recipe_results.append({
                "recipe_name": recipe_name,
                "predicted_kg": predicted,
                "actual_kg": actual,
                "error_pct": error_pct,
                "accuracy": accuracy,
            })

            week_error_sum += error_pct
            week_count += 1

        week_accuracy = round(100 - (week_error_sum / week_count), 1) if week_count > 0 else 0
        weeks_result.append({
            "week_start": week_start_str,
            "week_label": f"{week_start.month}/{week_start.day}~{week_end.month}/{week_end.day}",
            "accuracy": week_accuracy,
            "recipes": recipe_results,
        })

        total_error_sum += week_error_sum
        total_count += week_count

    overall = round(100 - (total_error_sum / total_count), 1) if total_count > 0 else None

    return {
        "has_data": True,
        "message": None,
        "weeks": weeks_result,
        "overall_accuracy": overall,
    }
