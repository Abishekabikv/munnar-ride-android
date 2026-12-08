package com.munnar.ridecompanion;

import android.content.Context;
import android.graphics.RectF;
import android.util.AttributeSet;
import android.view.MotionEvent;
import com.getcapacitor.CapacitorWebView;
import java.util.ArrayList;
import java.util.List;

public class NavigationWebView extends CapacitorWebView {

    private boolean navigationTouchEnabled = false;
    private boolean webGesture = true;

    private final List<RectF> controlRegions = new ArrayList<>();

    public NavigationWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    public void setNavigationTouchEnabled(boolean enabled) {
        navigationTouchEnabled = enabled;

        if (!enabled) {
            controlRegions.clear();
        }
    }

    public void setControlRegions(List<RectF> regions) {
        controlRegions.clear();
        controlRegions.addAll(regions);
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {

        if (!navigationTouchEnabled) {
            return super.dispatchTouchEvent(event);
        }

        if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {

            webGesture = false;

            float x = event.getX();
            float y = event.getY();

            for (RectF region : controlRegions) {
                if (region.contains(x, y)) {
                    webGesture = true;
                    break;
                }
            }
        }

        if (!webGesture) {
            return false;
        }

        return super.dispatchTouchEvent(event);
    }
}
