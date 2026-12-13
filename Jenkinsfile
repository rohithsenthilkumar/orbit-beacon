
pipeline {
    agent any

    options {
        timestamps()
        timeout(time: 20, unit: 'MINUTES')
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10'))
    }

    stages {
        stage('Checkout Verification') {
            steps {
                echo 'Beacon repository checked out successfully!'
                sh 'pwd'
                sh 'git rev-parse --short HEAD'
                sh 'ls -la'
            }
        }

        stage('Environment Verification') {
            steps {
                sh 'whoami'
                sh 'git --version'
                sh 'docker --version'
            }
        }

        stage('Lint and Test') {
            steps {
                script {
                    def services = ['api', 'worker', 'frontend']

                    for (service in services) {
                        stage("${service.capitalize()} Checks") {
                            sh """
                                docker run --rm \
                                  -v "\$WORKSPACE/services/${service}:/app" \
                                  -w /app \
                                  node:20-alpine \
                                  sh -c 'npm ci && npm run lint && npm test'
                            """
                        }
                    }
                }
            }
        }


        stage('Secret Scan') {
            steps {
                echo 'Scanning repository for exposed secrets...'

                sh '''
                    docker run --rm \
                      -v "$WORKSPACE:/repo:ro" \
                      ghcr.io/gitleaks/gitleaks:v8.30.1 \
                      detect \
                      --source=/repo \
                      --redact \
                      --no-banner \
                      --timeout=120
                '''
            }
        }
        
        stage('Build Docker Images') {
            steps {
                script {
                    // Get the short commit SHA
                    env.IMAGE_TAG = sh(
                        script: 'git rev-parse --short HEAD',
                        returnStdout: true
                    ).trim()

                    echo "Building images with tag: ${env.IMAGE_TAG}"

                    // Build API image
                    sh """
                        docker build \
                        -t orbit-api:${IMAGE_TAG} \
                            --build-arg GIT_COMMIT=${IMAGE_TAG} \
                            ./services/api
                    """

                    // Build Worker image
                    sh """
                        docker build \
                            -t orbit-worker:${IMAGE_TAG} \
                            ./services/worker
                    """

                    // Build Frontend image
                    sh """
                        docker build \
                            -t orbit-frontend:${IMAGE_TAG} \
                            ./services/frontend
                    """
                }
            }
        }
        stage('Trivy Image Scan') {
            steps {
                script {
                    def images = ['api', 'worker', 'frontend']

                    for (service in images) {
                        sh """
                            trivy --config "" image \
                                --ignorefile /dev/null \
                                --scanners vuln \
                                --severity HIGH,CRITICAL \
                                --exit-code 1 \
                                orbit-${service}:${IMAGE_TAG}
                        """
                    }
                }
            }
        }

        stage('Push Images to Docker Hub') {
            steps {
                withCredentials([
                    usernamePassword(
                        credentialsId: 'dockerhub-credentials',
                        usernameVariable: 'DOCKERHUB_USER',
                        passwordVariable: 'DOCKERHUB_TOKEN'
                    )
                ]) {
                    sh '''
                        set -e
                        set +x

                        echo "$DOCKERHUB_TOKEN" | docker login \
                            -u "$DOCKERHUB_USER" \
                            --password-stdin

                        for service in api worker frontend; do
                            docker tag \
                                "orbit-${service}:${IMAGE_TAG}" \
                                "$DOCKERHUB_USER/orbit-${service}:${IMAGE_TAG}"

                            docker push \
                                "$DOCKERHUB_USER/orbit-${service}:${IMAGE_TAG}"
                        done

                        docker logout
                    '''
                }
            }
        }

        
        
        stage('Deploy to EC2') {
            steps {
                script {
                        withCredentials([
                            usernamePassword(
                                credentialsId: 'dockerhub-credentials',
                                usernameVariable: 'DH_USER',
                                passwordVariable: 'DH_TOKEN'
                            ),
                            file(
                                credentialsId: 'orbit-env-file',
                                variable: 'ENV_FILE'
                        )
                    ]) {
                        sshagent(credentials: ['ec2-deploy-key']) {
                            sh '''
                                set -e
                                set +x

                                DEPLOY_DIR="/home/ubuntu/orbit-deploy"
                                DEPLOY_HOST="172.31.45.161"

                                echo "Preparing deployment directory..."

                                ssh -o StrictHostKeyChecking=accept-new \
                                    ubuntu@$DEPLOY_HOST \
                                    "mkdir -p $DEPLOY_DIR"

                                echo "Transferring deployment configuration..."

                                scp -o StrictHostKeyChecking=accept-new \
                                    docker-compose.yml \
                                    ubuntu@$DEPLOY_HOST:$DEPLOY_DIR/

                                scp -r -o StrictHostKeyChecking=accept-new \
                                    nginx \
                                    ubuntu@$DEPLOY_HOST:$DEPLOY_DIR/

                                scp -o StrictHostKeyChecking=accept-new \
                                    "$ENV_FILE" \
                                    ubuntu@$DEPLOY_HOST:$DEPLOY_DIR/.env

                                ssh -o StrictHostKeyChecking=accept-new \
                                    ubuntu@$DEPLOY_HOST \
                                    "chmod 600 $DEPLOY_DIR/.env"

                                echo "Authenticating with Docker Hub..."

                                printf '%s' "$DH_TOKEN" | ssh \
                                    -o StrictHostKeyChecking=accept-new \
                                    ubuntu@$DEPLOY_HOST \
                                    "docker login -u '$DH_USER' --password-stdin"

                                echo "Deploying and verifying commit: $IMAGE_TAG"

                                ssh -o StrictHostKeyChecking=accept-new \
                                    ubuntu@$DEPLOY_HOST \
                                    "bash -s -- '$IMAGE_TAG' '$DH_USER'" <<'REMOTE_SCRIPT'

                                set -Eeuo pipefail

                                NEW_TAG="$1"
                                DOCKERHUB_USER="$2"
                                DEPLOY_DIR="/home/ubuntu/orbit-deploy"

                                cd "$DEPLOY_DIR"

                                # Read the last successfully deployed version.
                                if [ ! -s .last-good-tag ]; then
                                    echo "ERROR: No previous successful deployment recorded."
                                    echo "Cannot guarantee automatic rollback."
                                    docker logout || true
                                    exit 1
                                fi

                                PREVIOUS_TAG=$(cat .last-good-tag)

                                echo "Previous working version: $PREVIOUS_TAG"
                                echo "New version: $NEW_TAG"

                                # Wait until all six services are healthy.
                                wait_for_healthy() {
                                    local attempt service container status
                                    local all_healthy

                                    for attempt in $(seq 1 60); do
                                        all_healthy=true

                                        for service in postgres redis api worker frontend nginx; do
                                            container=$(docker compose ps -q "$service")

                                            if [ -z "$container" ]; then
                                                all_healthy=false
                                                break
                                            fi

                                            status=$(docker inspect \
                                                --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' \
                                                "$container")

                                            if [ "$status" != "healthy" ]; then
                                                all_healthy=false
                                                break
                                            fi
                                        done

                                        if [ "$all_healthy" = true ]; then
                                            echo "All six services are healthy."
                                            return 0
                                        fi

                                        sleep 2
                                    done

                                    echo "ERROR: Services did not all become healthy."
                                    docker compose ps
                                    return 1
                                }

                                # Deploy a version and run its smoke tests.
                                deploy_and_verify() {
                                    local tag="$1"
                                    local version_json

                                    export IMAGE_TAG="$tag"
                                    export DOCKERHUB_USER

                                    echo "Pulling images for $tag..."
                                    docker compose pull || return 1

                                    echo "Starting services..."
                                    docker compose up -d --remove-orphans || return 1

                                    echo "Checking Nginx configuration..."
                                    docker compose exec -T nginx nginx -t || return 1
                                    docker compose exec -T nginx nginx -s reload || return 1

                                    echo "Waiting for healthy containers..."
                                    wait_for_healthy || return 1

                                    echo "Testing API health endpoint..."
                                    curl -fsS http://127.0.0.1/health || return 1
                                    echo

                                    echo "Testing frontend..."
                                    curl -fsS -o /dev/null http://127.0.0.1/ || return 1

                                    echo "Testing deployed version..."
                                    version_json=$(curl -fsS http://127.0.0.1/version) || return 1
                                    echo "$version_json"
                                    # Keep Python on one line to avoid indentation errors in nested scripts.
                                    printf '%s' "$version_json" |
                                        python3 -c 'import json,sys; actual=json.load(sys.stdin).get("commit"); expected="intentionally-wrong-sha"; print(f"Version verified: {actual}") if actual == expected else sys.exit(f"SHA mismatch: expected {expected}, got {actual}")' || return 1

                                    return 0
                                }

                                # Attempt the new deployment.
                                echo "Attempting deployment of $NEW_TAG..."

                                if deploy_and_verify "$NEW_TAG"; then
                                    echo "New deployment passed all checks."

                                    printf '%s\n' "$NEW_TAG" > .last-good-tag.tmp
                                    mv .last-good-tag.tmp .last-good-tag

                                    echo "Recorded $NEW_TAG as the last known good version."

                                    docker logout || true
                                    exit 0
                                else
                                    DEPLOY_STATUS=$?

                                    echo "ERROR: New deployment failed with status $DEPLOY_STATUS."
                                    echo "Rolling back to $PREVIOUS_TAG..."
                                fi

                                # Attempt rollback.
                                if deploy_and_verify "$PREVIOUS_TAG"; then
                                    echo "Rollback successful."
                                    echo "Previous version $PREVIOUS_TAG is running."

                                    docker logout || true

                                    # Return failure because the new deployment failed,
                                    # even though rollback recovered the previous version.
                                    exit 1
                                else
                                    ROLLBACK_STATUS=$?

                                    echo "CRITICAL: Automatic rollback failed with status $ROLLBACK_STATUS."
                                    docker compose ps
                                    docker compose logs --tail=50

                                    docker logout || true
                                    exit 1
                                fi

                                echo "CRITICAL: Automatic rollback also failed."
                                docker compose ps
                                docker compose logs --tail=50
                                docker logout || true
                                exit 1

REMOTE_SCRIPT
                            '''
                        }
                    }
                }
            }
        }






    }
}
