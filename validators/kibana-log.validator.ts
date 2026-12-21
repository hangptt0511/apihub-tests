import { BACKEND_LOG_TYPE, type ApiLog } from '../models/kibana.model';

/** Nhận biết log của một lần gọi API đã lên Kibana chưa. Không extend BaseValidator vì log không có envelope */
export class KibanaLogValidator {
    /** Đã có log của request tới API hub (không assert): flow dùng để biết còn phải chờ log không */
    isComplete(logs: ApiLog[]): boolean {
        return logs.some((log) => log.log_type === BACKEND_LOG_TYPE);
    }
}
