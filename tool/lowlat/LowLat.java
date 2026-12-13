import android.os.Binder;
import android.os.IBinder;
import android.os.WorkSource;
import java.lang.reflect.Method;

/**
 * Holds a WIFI_MODE_FULL_LOW_LATENCY Wi-Fi lock attributed (WorkSource) to the given app UIDs.
 * Android only activates a low-latency lock while one of its UIDs is in the foreground with the
 * screen on, so this costs nothing until e.g. PS Remote Play is in front — then the Wi-Fi chip
 * goes into low-latency mode (power-save off + driver ultra-low-latency, which also holds off
 * background scans). Needs shell privileges (UPDATE_DEVICE_STATS) — run via Shizuku/rish:
 *   CLASSPATH=lowlat.dex app_process /system/bin LowLat <uid> [uid...]
 */
public class LowLat {
    public static void main(String[] args) throws Exception {
        IBinder b = (IBinder) Class.forName("android.os.ServiceManager")
                .getMethod("getService", String.class).invoke(null, "wifi");
        Object wifi = Class.forName("android.net.wifi.IWifiManager$Stub")
                .getMethod("asInterface", IBinder.class).invoke(null, b);

        WorkSource ws = new WorkSource();
        Method add = WorkSource.class.getMethod("add", int.class);
        for (String a : args) add.invoke(ws, Integer.parseInt(a));

        Method acq = null, rel = null;
        for (Method m : wifi.getClass().getMethods()) {
            if (m.getName().equals("acquireWifiLock")) acq = m;
            if (m.getName().equals("releaseWifiLock")) rel = m;
        }
        if (acq == null) throw new IllegalStateException("acquireWifiLock not found");
        System.out.println("acquireWifiLock: " + acq);

        final IBinder token = new Binder();
        Class<?>[] pt = acq.getParameterTypes();
        Object[] av = new Object[pt.length];
        int strIdx = 0;
        for (int i = 0; i < pt.length; i++) {
            if (pt[i] == IBinder.class) av[i] = token;
            else if (pt[i] == int.class) av[i] = 4;                       // WIFI_MODE_FULL_LOW_LATENCY
            else if (pt[i] == String.class) av[i] = (strIdx++ == 0) ? "netkit-game-lowlat" : "com.android.shell";
            else if (pt[i] == WorkSource.class) av[i] = ws;
            else av[i] = null;                                             // Bundle extras
        }
        Object ok = acq.invoke(wifi, av);
        System.out.println("acquired=" + ok + " for " + ws);
        System.out.flush();

        final Object wifiF = wifi;
        final Method relF = rel;
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            try {
                Object[] r = new Object[relF.getParameterCount()];
                r[0] = token;
                relF.invoke(wifiF, r);
            } catch (Throwable ignored) { }
        }));
        Object forever = new Object();
        synchronized (forever) { forever.wait(); }
    }
}
