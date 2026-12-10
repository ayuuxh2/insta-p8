import styles from "../dashboard.module.css"
import { IceBreakersManager } from "@/components/dashboard/IceBreakersManager"

export default function IceBreakersPage() {
    return (
        <div className={styles.page}>
            <IceBreakersManager />
        </div>
    )
}
