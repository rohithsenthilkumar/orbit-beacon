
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

                                        echo "Pulling and deploying images..."

                                        ssh -o StrictHostKeyChecking=accept-new \
                                            ubuntu@$DEPLOY_HOST \
                                            "cd $DEPLOY_DIR &&
                                             IMAGE_TAG='$IMAGE_TAG' \
                                             DOCKERHUB_USER='$DH_USER' \
                                             docker compose pull &&
                                             IMAGE_TAG='$IMAGE_TAG' \
                                             DOCKERHUB_USER='$DH_USER' \
                                             docker compose up -d --remove-orphans &&
                                             docker logout"

                                        echo "Deployment completed for commit: $IMAGE_TAG"
                                    '''
                                }
                            }
                        }
                    }
                }





    }
}
